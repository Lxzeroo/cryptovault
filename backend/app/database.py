"""Keep the original table readable and isolate the v2 format."""
import os
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Integer, LargeBinary, String, Text, create_engine, delete, select
from sqlalchemy.orm import declarative_base, sessionmaker

engine = create_engine(
    os.getenv("DATABASE_URL", "sqlite:///./cryptovault.db"),
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(bind=engine)
Base = declarative_base()


def utcnow():
    # Existing SQLite timestamps are naive UTC.
    return datetime.now(timezone.utc).replace(tzinfo=None)


class VaultFile(Base):
    """Legacy rows only. Never write a new share to this table."""
    __tablename__ = "vault_files"

    id = Column(String, primary_key=True)
    filename = Column(String, nullable=False)
    ciphertext = Column(Text, nullable=False)
    iv = Column(String, nullable=False)
    wrapped_key = Column(Text, nullable=False)
    sha256_hash = Column(String, nullable=False)
    burn_after_download = Column(Boolean, default=False)
    downloaded = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)
    expires_at = Column(DateTime, nullable=True)


class Share(Base):
    __tablename__ = "shares_v2"

    id = Column(String, primary_key=True)
    ciphertext = Column(Text, nullable=False)
    iv = Column(String, nullable=False)
    wrapped_key = Column(Text, nullable=False)
    read_hash = Column(String(64), nullable=False)
    revoke_hash = Column(String(64), nullable=False)
    burn_hash = Column(String(64))
    expires_at = Column(DateTime, nullable=False, index=True)


class LargeTransfer(Base):
    __tablename__ = "large_transfers"

    id = Column(String, primary_key=True)
    size = Column(Integer, nullable=False)
    received = Column(Integer, nullable=False, default=0)
    upload_deadline = Column(DateTime, nullable=False)


class SharePart(Base):
    __tablename__ = "share_parts"

    share_id = Column(String, primary_key=True)
    offset = Column(Integer, primary_key=True)
    data = Column(LargeBinary, nullable=False)


def prune():
    with SessionLocal.begin() as db:
        now = utcnow()
        interrupted = select(LargeTransfer.id).where(
            LargeTransfer.received < LargeTransfer.size,
            LargeTransfer.upload_deadline <= now,
        )
        db.execute(delete(Share).where((Share.expires_at <= now) | Share.id.in_(interrupted)))
        active = select(Share.id)
        db.execute(delete(SharePart).where(SharePart.share_id.not_in(active)))
        db.execute(delete(LargeTransfer).where(LargeTransfer.id.not_in(active)))
        db.execute(delete(VaultFile).where(
            (VaultFile.expires_at <= now) | VaultFile.downloaded.is_(True)
        ))


def init_db():
    Base.metadata.create_all(bind=engine)
    prune()


def get_db():
    with SessionLocal() as db:
        yield db
