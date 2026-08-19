from pydantic import BaseModel
from typing import Optional


class UploadRequest(BaseModel):
    filename: str
    ciphertext: str        # base64 AES-GCM ciphertext (produced in the browser)
    iv: str                 # base64 nonce/IV used for AES-GCM
    wrapped_key: str        # base64 AES key, wrapped with the receiver's RSA public key
    sha256_hash: str        # hex SHA-256 digest of the original plaintext file
    burn_after_download: bool = False
    expiry_hours: Optional[int] = 24


class UploadResponse(BaseModel):
    share_id: str
    expires_at: Optional[str]


class VaultFileResponse(BaseModel):
    filename: str
    ciphertext: str
    iv: str
    wrapped_key: str
    sha256_hash: str

    class Config:
        from_attributes = True


class VerifyRequest(BaseModel):
    share_id: str
    sha256_hash: str
