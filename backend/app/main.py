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

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import Share, VaultFile, get_db, init_db, prune, utcnow
from app.schemas import MAX_BASE64, UploadRequest

MAX_BODY = MAX_BASE64 + 4096
MAX_SHARES = int(os.getenv("MAX_SHARES", "100"))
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
    task = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


app = FastAPI(title="CryptoVault API", version="2.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST", "DELETE"],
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


async def bounded_upload(request: Request):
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

    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Expected JSON")
    length = request.headers.get("content-length")
    if length is not None:
        if not re.fullmatch("[0-9]{1,12}", length):
            raise HTTPException(400, "Invalid content length")
        if int(length) > MAX_BODY:
            raise HTTPException(413, "Upload too large")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BODY:
            raise HTTPException(413, "Upload too large")
        body.extend(chunk)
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
    share_id = secrets.token_urlsafe(24)
    revoke_token = secrets.token_hex(32)
    expires = utcnow() + timedelta(hours=payload.expiry_hours)
    # Serialize the capacity check and insert across SQLite connections.
    db.execute(text("BEGIN IMMEDIATE"))
    if db.scalar(select(func.count()).select_from(Share)) >= MAX_SHARES:
        raise HTTPException(503, "Vault capacity reached. Try again later.")
    db.add(Share(id=share_id, expires_at=expires, revoke_hash=digest(revoke_token),
                 **payload.model_dump(exclude={"expiry_hours"})))
    db.commit()
    return {"share_id": share_id, "expires_at": expires.isoformat() + "Z",
            "revoke_token": revoke_token}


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
    return {"version": 2, "ciphertext": record.ciphertext, "iv": record.iv,
            "wrapped_key": record.wrapped_key, "burn": record.burn_hash is not None}


def remove_one(db, statement):
    # The predicate and delete must be one operation even for concurrent confirms.
    if db.execute(statement).rowcount != 1:
        raise unavailable()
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
    ))


@app.delete("/api/file/{share_id}")
def revoke(share_id: str, authorization: str | None = Header(None), db: Session = Depends(get_db)):
    return remove_one(db, delete(Share).where(
        Share.id == share_id, Share.revoke_hash == bearer_hash(authorization)
    ))
