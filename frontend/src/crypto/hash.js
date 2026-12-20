// SHA-256: integrity check. Hashing the plaintext before encryption and
// again after decryption lets the receiver prove the file arrived byte-for-byte
// intact — AES-GCM's auth tag already proves the ciphertext wasn't tampered
// with, so this hash is the human-readable "fingerprint" story for the report.
import { bufferToHex } from "./encoding.js";

export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return bufferToHex(digest);
}
