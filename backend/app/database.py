"""
SQLite storage layer.

CryptoVault's server never sees plaintext. Every column here holds either
ciphertext, a wrapped key, a hash, or plain metadata (filename, timestamps).
The AES key that actually protects the file is encrypted (RSA-OAEP) before
it ever reaches this table.
"""
from datetime import datetime, timedelta
from sqlalchemy import create_engine, Column, String, DateTime, Boolean, Text
from sqlalchemy.orm import declarative_base, sessionmaker

DATABASE_URL = "sqlite:///./cryptovault.db"

engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class VaultFile(Base):
    __tablename__ = "vault_files"

    id = Column(String, primary_key=True, index=True)          # share link token
    filename = Column(String, nullable=False)
    ciphertext = Column(Text, nullable=False)                  # base64 AES-GCM output
    iv = Column(String, nullable=False)                        # base64, 12 bytes for GCM
    wrapped_key = Column(Text, nullable=False)                 # base64 RSA-OAEP-wrapped AES key
    sha256_hash = Column(String, nullable=False)                # hex digest of the ORIGINAL plaintext
    burn_after_download = Column(Boolean, default=False)
    downloaded = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    expires_at = Column(DateTime, nullable=True)
    # Bumped if the client-side share-package format (see frontend
    # crypto/share.js) ever changes shape. Never used to store secret
    # material -- just lets the frontend recognize/reject old links cleanly.
    crypto_version = Column(String, default="1")


def init_db():
    Base.metadata.create_all(bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def default_expiry(hours: int = 24) -> datetime:
    return datetime.utcnow() + timedelta(hours=hours)
