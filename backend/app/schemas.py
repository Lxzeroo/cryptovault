import base64
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_CIPHERTEXT = 10 * 1024 * 1024 + 4096 + 16  # file, encrypted header, GCM tag
MAX_BASE64 = 4 * ((MAX_CIPHERTEXT + 2) // 3)
Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class UploadRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    ciphertext: str = Field(max_length=MAX_BASE64)
    iv: str = Field(max_length=16)
    wrapped_key: str = Field(max_length=684)
    read_hash: Digest
    burn_hash: Digest | None = None
    expiry_hours: int = Field(default=24, ge=1, le=168)

    @field_validator("ciphertext", "iv", "wrapped_key")
    @classmethod
    def validate_bytes(cls, value, info):
        size = len(base64.b64decode(value, validate=True))
        if info.field_name == "iv" and size != 12:
            raise ValueError("Expected 96-bit IV")
        if info.field_name == "wrapped_key" and size not in (256, 384, 512):
            raise ValueError("Invalid wrapped key size")
        if info.field_name == "ciphertext" and not 20 <= size <= MAX_CIPHERTEXT:
            raise ValueError("Invalid encrypted file size")
        return value
