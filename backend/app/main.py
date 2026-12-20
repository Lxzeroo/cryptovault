"""Storage for browser-encrypted files. Only token digests are persisted."""
import asyncio
import hashlib
import logging
import os
import re
import secrets
from collections import OrderedDict
from contextlib import asynccontextmanager
from datetime import timedelta
from time import monotonic

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import ValidationError
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import LargeTransfer, SessionLocal, Share, SharePart, VaultFile, get_db, init_db, prune, utcnow
from app.schemas import LargeUploadRequest, MAX_BASE64, MAX_LARGE_CIPHERTEXT, UploadRequest

MAX_BODY = MAX_BASE64 + 4096
MAX_SHARES = int(os.getenv("MAX_SHARES", "100"))
MAX_LARGE_STORAGE = int(os.getenv("MAX_LARGE_STORAGE", str(1024**3)))
PART_SIZE = 8 * 1024 * 1024
origins = [s.strip() for s in os.getenv(
    "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",") if s.strip()]
if "*" in origins:
    raise ValueError("Set explicit frontend origins")


async def cleanup():
    while True:
        await asyncio.sleep(300)
        try:
            await run_in_threadpool(prune)
        except SQLAlchemyError:
            logging.error("Expired share cleanup failed. Retrying in five minutes.")


@asynccontextmanager
async def lifespan(app):
    init_db()
    app.state.part_uploads = asyncio.Semaphore(4)
    task = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


app = FastAPI(title="CryptoVault API", version="2.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def privacy_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request, error):
    return JSONResponse({"detail": "Invalid request"}, status_code=422)


def digest(token: str):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def bearer_hash(authorization):
    match = re.fullmatch(r"Bearer ([a-f0-9]{64})", authorization or "")
    if not match:
        raise HTTPException(401, "Complete link or sender credential required",
                            headers={"WWW-Authenticate": "Bearer"})
    return digest(match[1])


def unavailable():
    return HTTPException(404, "Share unavailable. Check the link, expiry or revocation.")


# Per-process protection for a small SQLite deployment. Limit tracked clients
# as well as request volume. Use a shared gateway limit across replicas.
windows = OrderedDict()


def limit_uploads(request: Request):
    client = request.client.host if request.client else "unknown"
    now = monotonic()
    start, count = windows.pop(client, (now, 0))
    if now - start >= 60:
        start, count = now, 0
    windows[client] = (start, count + 1)
    if len(windows) > 4096:
        windows.popitem(last=False)
    if count >= 10:
        raise HTTPException(429, "Upload limit reached. Retry in a minute.",
                            headers={"Retry-After": "60"})


async def read_body(request: Request, limit: int, content_type: str):
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != content_type:
        raise HTTPException(415, "Unexpected content type")
    length = request.headers.get("content-length")
    if length is not None:
        if not re.fullmatch("[0-9]{1,12}", length):
            raise HTTPException(400, "Invalid content length")
        if int(length) > limit:
            raise HTTPException(413, "Upload too large")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > limit:
            raise HTTPException(413, "Upload too large")
        body.extend(chunk)
    return body


async def bounded_upload(request: Request):
    limit_uploads(request)
    body = await read_body(request, MAX_BODY, "application/json")
    try:
        return await run_in_threadpool(UploadRequest.model_validate_json, body)
    except ValidationError:
        raise HTTPException(422, "Invalid encrypted upload or expiry") from None


@app.get("/")
def root():
    return {"status": "ok", "service": "CryptoVault API"}


@app.get("/api/health")
def health():
    return {"status": "healthy", "time": utcnow().isoformat() + "Z"}


@app.post("/api/upload")
def upload_file(payload: UploadRequest = Depends(bounded_upload), db: Session = Depends(get_db)):
    return create_share(db, payload)


@app.post("/api/upload/large")
async def begin_large_upload(request: Request):
    limit_uploads(request)
    body = await read_body(request, 4096, "application/json")
    try:
        payload = LargeUploadRequest.model_validate_json(body)
    except ValidationError:
        raise HTTPException(422, "Invalid encrypted upload or expiry") from None

    def create():
        with SessionLocal() as db:
            return create_share(db, payload, size=payload.size)

    return await run_in_threadpool(create)


def create_share(db, payload, size=None):
    share_id = secrets.token_urlsafe(24)
    revoke_token = secrets.token_hex(32)
    expires = utcnow() + timedelta(hours=payload.expiry_hours)
    # Serialize the capacity check and insert across SQLite connections.
    db.execute(text("BEGIN IMMEDIATE"))
    if db.scalar(select(func.count()).select_from(Share)) >= MAX_SHARES:
        raise HTTPException(503, "Vault capacity reached. Try again later.")
    fields = payload.model_dump(exclude={"expiry_hours", "size"})
    if size is not None:
        reserved = db.scalar(select(func.coalesce(func.sum(LargeTransfer.size), 0)))
        if reserved + size > MAX_LARGE_STORAGE:
            raise HTTPException(503, "Vault capacity reached. Try again later.")
        db.add(LargeTransfer(id=share_id, size=size, upload_deadline=utcnow() + timedelta(minutes=45)))
        fields["ciphertext"] = ""
    db.add(Share(id=share_id, expires_at=expires, revoke_hash=digest(revoke_token), **fields))
    db.commit()
    return {"share_id": share_id, "expires_at": expires.isoformat() + "Z",
            "revoke_token": revoke_token}


@app.put("/api/file/{share_id}/content", status_code=204)
async def upload_part(
    share_id: str, request: Request, offset: int = Query(ge=0, lt=MAX_LARGE_CIPHERTEXT),
    authorization: str | None = Header(None),
):
    credential = bearer_hash(authorization)
    async with request.app.state.part_uploads:
        expected = await run_in_threadpool(part_length, share_id, offset, credential)
        try:
            async with asyncio.timeout(120):
                data = await read_body(request, expected, "application/octet-stream")
        except TimeoutError:
            raise HTTPException(408, "Upload part timed out") from None
        await run_in_threadpool(save_part, share_id, offset, credential, data)


def active_transfer(db, share_id, offset, credential):
    now = utcnow()
    transfer = db.scalar(select(LargeTransfer).join(Share, Share.id == LargeTransfer.id).where(
        Share.id == share_id, Share.revoke_hash == credential,
        Share.expires_at > now, LargeTransfer.upload_deadline > now,
    ))
    if not transfer:
        raise unavailable()
    if transfer.received != offset or offset >= transfer.size:
        raise HTTPException(409, "Unexpected upload position")
    return transfer


def part_length(share_id, offset, credential):
    with SessionLocal() as db:
        return min(PART_SIZE, active_transfer(db, share_id, offset, credential).size - offset)


def save_part(share_id, offset, credential, data):
    with SessionLocal.begin() as db:
        db.execute(text("BEGIN IMMEDIATE"))
        transfer = active_transfer(db, share_id, offset, credential)
        if len(data) != min(PART_SIZE, transfer.size - offset):
            raise HTTPException(422, "Unexpected upload part size")
        db.add(SharePart(share_id=share_id, offset=offset, data=bytes(data)))
        transfer.received += len(data)


@app.get("/api/file/{share_id}/content")
def get_content(share_id: str, authorization: str | None = Header(None), db: Session = Depends(get_db)):
    credential = bearer_hash(authorization)
    size = db.scalar(select(LargeTransfer.size).join(Share, Share.id == LargeTransfer.id).where(
        Share.id == share_id, Share.read_hash == credential, Share.expires_at > utcnow(),
        LargeTransfer.received == LargeTransfer.size,
    ))
    if size is None:
        raise unavailable()

    def parts():
        for offset in range(0, size, PART_SIZE):
            with SessionLocal() as session:
                value = session.scalar(select(SharePart.data).where(
                    SharePart.share_id == share_id, SharePart.offset == offset
                ))
            if value is None:
                return  # Revoked during download. The client rejects the incomplete ciphertext.
            yield value

    return StreamingResponse(parts(), media_type="application/octet-stream",
                             headers={"Content-Length": str(size)})


@app.get("/api/file/{share_id}")
def get_file(share_id: str, authorization: str | None = Header(None), db: Session = Depends(get_db)):
    if re.fullmatch(r"[A-Za-z0-9_-]{16}", share_id):
        legacy = db.get(VaultFile, share_id)
        if not legacy or legacy.downloaded or (legacy.expires_at and legacy.expires_at <= utcnow()):
            raise unavailable()
        return {"version": 1, "ciphertext": legacy.ciphertext, "iv": legacy.iv,
                "wrapped_key": legacy.wrapped_key, "filename": legacy.filename,
                "sha256_hash": legacy.sha256_hash, "burn": legacy.burn_after_download}

    read_hash = bearer_hash(authorization)
    record = db.scalar(select(Share).where(
        Share.id == share_id, Share.read_hash == read_hash, Share.expires_at > utcnow()
    ))
    if not record:
        raise unavailable()
    metadata = {"version": 2, "iv": record.iv, "wrapped_key": record.wrapped_key,
                "burn": record.burn_hash is not None}
    if record.ciphertext:
        return {**metadata, "ciphertext": record.ciphertext}
    transfer = db.get(LargeTransfer, share_id)
    if not transfer or transfer.received != transfer.size:
        raise unavailable()
    return {**metadata, "binary": True}


def remove_one(db, statement, share_id=None):
    # The predicate and delete must be one operation even for concurrent confirms.
    if db.execute(statement).rowcount != 1:
        raise unavailable()
    if share_id is not None:
        db.execute(delete(SharePart).where(SharePart.share_id == share_id))
        db.execute(delete(LargeTransfer).where(LargeTransfer.id == share_id))
    db.commit()
    return Response(status_code=204)


@app.post("/api/file/{share_id}/confirm")
def confirm(share_id: str, authorization: str | None = Header(None), db: Session = Depends(get_db)):
    if re.fullmatch(r"[A-Za-z0-9_-]{16}", share_id):
        # Old links have no proof or separate read token. Keep this confined to v1.
        return remove_one(db, delete(VaultFile).where(
            VaultFile.id == share_id, VaultFile.burn_after_download.is_(True),
            VaultFile.downloaded.is_not(True),
            VaultFile.expires_at.is_(None) | (VaultFile.expires_at > utcnow())
        ))
    proof = bearer_hash(authorization)
    return remove_one(db, delete(Share).where(
        Share.id == share_id, Share.burn_hash == proof, Share.expires_at > utcnow()
    ), share_id)


@app.delete("/api/file/{share_id}")
def revoke(share_id: str, authorization: str | None = Header(None), db: Session = Depends(get_db)):
    return remove_one(db, delete(Share).where(
        Share.id == share_id, Share.revoke_hash == bearer_hash(authorization)
    ), share_id)
