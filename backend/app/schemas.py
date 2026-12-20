import base64
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator

HEADER_AND_TAG = 4096 + 16
MAX_CIPHERTEXT = 10 * 1024 * 1024 + HEADER_AND_TAG
MAX_LARGE_CIPHERTEXT = 100_000_000 + HEADER_AND_TAG
MAX_BASE64 = 4 * ((MAX_CIPHERTEXT + 2) // 3)
Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class UploadMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    iv: str = Field(max_length=16)
    wrapped_key: str = Field(max_length=684)
    read_hash: Digest
    burn_hash: Digest | None = None
    expiry_hours: int = Field(default=24, ge=1, le=168)

    @field_validator("iv", "wrapped_key")
    @classmethod
    def validate_bytes(cls, value, info):
        size = len(base64.b64decode(value, validate=True))
        if info.field_name == "iv" and size != 12:
            raise ValueError("Expected 96-bit IV")
        if info.field_name == "wrapped_key" and size not in (256, 384, 512):
            raise ValueError("Invalid wrapped key size")
        return value


class UploadRequest(UploadMetadata):
    ciphertext: str = Field(max_length=MAX_BASE64)

    @field_validator("ciphertext")
    @classmethod
    def validate_ciphertext(cls, value):
        if not 20 <= len(base64.b64decode(value, validate=True)) <= MAX_CIPHERTEXT:
            raise ValueError("Invalid encrypted file size")
        return value


class LargeUploadRequest(UploadMetadata):
    size: int = Field(ge=20, le=MAX_LARGE_CIPHERTEXT)
