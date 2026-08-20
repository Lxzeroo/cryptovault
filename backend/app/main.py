"""
CryptoVault backend.

This service is intentionally "blind": it stores AES-GCM ciphertext, an
RSA-OAEP-wrapped AES key, and a SHA-256 hash -- but it never receives a
plaintext file or a private key. All three cryptographic operations
(AES-256-GCM encryption, RSA-OAEP key wrapping, SHA-256 hashing) happen
client-side via the Web Crypto API before anything is uploaded here.

The RSA private key needed to unwrap a file's AES key is generated
per-file, client-side, and travels only in the URL fragment of the share
link -- a fragment is never sent to any server by the browser, so this
API never sees it. See frontend/src/crypto/share.js.
"""
import os
import secrets
from datetime import datetime

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from app.database import init_db, get_db, VaultFile, default_expiry
from app.schemas import UploadRequest, UploadResponse, VaultFileResponse, VerifyRequest

app = FastAPI(
    title="CryptoVault API",
    description="Blind storage backend for end-to-end encrypted file sharing.",
    version="1.0.0",
)

# Allowed frontend origins, comma-separated via env var. Falls back to local
# dev servers only -- add your deployed Vercel URL here in production, e.g.
# ALLOWED_ORIGINS=https://cryptovault.vercel.app,http://localhost:5173
_default_origins = "http://localhost:5173,http://127.0.0.1:5173"
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", _default_origins).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    init_db()


@app.get("/")
def root():
    return {"status": "ok", "service": "CryptoVault API"}


@app.get("/api/health")
def health():
    return {"status": "healthy", "time": datetime.utcnow().isoformat()}


@app.post("/api/upload", response_model=UploadResponse)
def upload_file(payload: UploadRequest, db: Session = Depends(get_db)):
    """
    Store an already-encrypted file. The server never decrypts anything here --
    it just persists ciphertext + wrapped key + hash and hands back a share id.
    """
    share_id = secrets.token_urlsafe(12)
    expires_at = default_expiry(payload.expiry_hours) if payload.expiry_hours else None

    record = VaultFile(
        id=share_id,
        filename=payload.filename,
        ciphertext=payload.ciphertext,
        iv=payload.iv,
        wrapped_key=payload.wrapped_key,
        sha256_hash=payload.sha256_hash,
        burn_after_download=payload.burn_after_download,
        expires_at=expires_at,
    )
    db.add(record)
    db.commit()

    return UploadResponse(
        share_id=share_id,
        expires_at=expires_at.isoformat() if expires_at else None,
    )


@app.get("/api/file/{share_id}", response_model=VaultFileResponse)
def get_file(share_id: str, db: Session = Depends(get_db)):
    """
    Return the ciphertext bundle for a share id so the receiver's browser can
    unwrap the AES key (using the ephemeral RSA private key carried in the
    URL fragment) and decrypt locally.

    Important: this does NOT mark a burn-after-download file as consumed.
    That only happens via POST /api/file/{id}/confirm, once the browser has
    actually finished decrypting and verifying the file -- a failed RSA
    unwrap or AES-GCM decrypt must never burn the share.
    """
    record = db.query(VaultFile).filter(VaultFile.id == share_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Share link not found or expired")

    if record.expires_at and record.expires_at < datetime.utcnow():
        db.delete(record)
        db.commit()
        raise HTTPException(status_code=410, detail="This share has expired")

    if record.burn_after_download and record.downloaded:
        raise HTTPException(status_code=410, detail="This file was burn-after-download and has already been consumed")

    return record


@app.post("/api/file/{share_id}/confirm")
def confirm_download(share_id: str, db: Session = Depends(get_db)):
    """
    Marks a burn-after-download share as consumed. Call this ONLY after the
    browser has successfully unwrapped the AES key, decrypted the file, and
    verified its SHA-256 hash -- see ReceivePage.jsx.
    """
    record = db.query(VaultFile).filter(VaultFile.id == share_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Share link not found")

    if record.burn_after_download:
        if record.downloaded:
            raise HTTPException(status_code=410, detail="This file was burn-after-download and has already been consumed")
        record.downloaded = True
        db.commit()

    return {"confirmed": True}


@app.post("/api/verify")
def verify_integrity(payload: VerifyRequest, db: Session = Depends(get_db)):
    """
    Cross-check a hash the client computed after decryption against the hash
    recorded at upload time. This is a convenience/defense-in-depth endpoint --
    the browser also compares the two hashes itself and does not rely on this
    call to decide whether decryption succeeded.
    """
    record = db.query(VaultFile).filter(VaultFile.id == payload.share_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Share link not found")

    match = secrets.compare_digest(record.sha256_hash, payload.sha256_hash)
    return {"verified": match}


@app.delete("/api/file/{share_id}")
def delete_file(share_id: str, db: Session = Depends(get_db)):
    record = db.query(VaultFile).filter(VaultFile.id == share_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Share link not found")
    db.delete(record)
    db.commit()
    return {"deleted": True}

