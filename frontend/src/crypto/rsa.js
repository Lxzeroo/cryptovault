// RSA-OAEP: solves the key-exchange problem. AES is fast but both sides need
// the same key; RSA lets the sender encrypt that AES key with the receiver's
// PUBLIC key so only the receiver's PRIVATE key can ever unwrap it.
import { bufferToBase64, base64ToBuffer } from "./encoding.js";

/** Generate a 2048-bit RSA-OAEP keypair for a user (run once, stored locally). */
export async function generateRsaKeyPair() {
  return crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"]
  );
}

/** Wrap (encrypt) a raw AES key with the receiver's RSA public key. */
export async function wrapAesKey(rawAesKeyBuffer, publicKey) {
  const wrapped = await crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    publicKey,
    rawAesKeyBuffer
  );
  return bufferToBase64(wrapped);
}

/** Unwrap (decrypt) the AES key with the receiver's RSA private key. */
export async function unwrapAesKey(wrappedKeyB64, privateKey) {
  const wrapped = base64ToBuffer(wrappedKeyB64);
  return crypto.subtle.decrypt({ name: "RSA-OAEP" }, privateKey, wrapped);
}

/** Export a public key to a shareable base64 SPKI string (safe to publish). */
export async function exportPublicKey(publicKey) {
  const spki = await crypto.subtle.exportKey("spki", publicKey);
  return bufferToBase64(spki);
}

/** Export a private key to base64 PKCS8 — keep this LOCAL, never upload it. */
export async function exportPrivateKey(privateKey) {
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", privateKey);
  return bufferToBase64(pkcs8);
}

/** Re-import a public key from its base64 SPKI form. */
export async function importPublicKey(spkiB64) {
  const spki = base64ToBuffer(spkiB64);
  return crypto.subtle.importKey(
    "spki",
    spki,
    { name: "RSA-OAEP", hash: "SHA-256" },
    true,
    ["encrypt"]
  );
}

/** Re-import a private key from its base64 PKCS8 form. */
export async function importPrivateKey(pkcs8B64) {
  const pkcs8 = base64ToBuffer(pkcs8B64);
  return crypto.subtle.importKey(
    "pkcs8",
    pkcs8,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["decrypt"]
  );
}
