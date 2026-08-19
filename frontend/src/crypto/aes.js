// AES-256-GCM: confidentiality + built-in integrity (authenticated encryption).
// This is the algorithm that actually protects the file contents. A fresh
// random key + IV is generated per file, so no key is ever reused.
import { bufferToBase64, base64ToBuffer } from "./encoding";

/** Generate a new random AES-256 key for a single file. */
export async function generateAesKey() {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true, // extractable — we need to export it so it can be RSA-wrapped
    ["encrypt", "decrypt"]
  );
}

/** Encrypt a File/Blob's bytes with AES-256-GCM. Returns base64 ciphertext + IV. */
export async function encryptFile(file, aesKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit nonce, GCM standard
  const fileBuffer = await file.arrayBuffer();

  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    fileBuffer
  );

  return {
    ciphertext: bufferToBase64(ciphertext),
    iv: bufferToBase64(iv),
    plaintextBuffer: fileBuffer, // returned so the caller can hash it before it goes out of scope
  };
}

/** Decrypt base64 ciphertext back into raw bytes. Throws if the auth tag doesn't match. */
export async function decryptFile(ciphertextB64, ivB64, aesKey) {
  const ciphertext = base64ToBuffer(ciphertextB64);
  const iv = base64ToBuffer(ivB64);

  // AES-GCM verifies the authentication tag automatically here — tampering
  // with even one byte of ciphertext makes this throw instead of returning
  // corrupted data.
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv) },
    aesKey,
    ciphertext
  );

  return plaintext;
}

/** Export a raw AES key (needed so it can be wrapped with RSA-OAEP). */
export async function exportAesKeyRaw(aesKey) {
  return crypto.subtle.exportKey("raw", aesKey);
}

/** Re-import a raw AES key after it's been RSA-unwrapped. */
export async function importAesKeyRaw(rawKeyBuffer) {
  return crypto.subtle.importKey(
    "raw",
    rawKeyBuffer,
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"]
  );
}
