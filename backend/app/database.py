"""Keep the original table readable and isolate the v2 format."""
import os
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, String, Text, create_engine, delete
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


def prune():
    with SessionLocal.begin() as db:
        now = utcnow()
        db.execute(delete(Share).where(Share.expires_at <= now))
        db.execute(delete(VaultFile).where(
            (VaultFile.expires_at <= now) | VaultFile.downloaded.is_(True)
        ))


def init_db():
    Base.metadata.create_all(bind=engine)
    prune()


def get_db():
    with SessionLocal() as db:
        yield db
