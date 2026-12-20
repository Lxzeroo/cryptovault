import { base64ToBuffer, bufferToBase64 } from "./encoding.js";

const encoder = new TextEncoder();

async function derive(passphrase, salt, purpose) {
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, [purpose]
  );
}

export async function protect(secret, passphrase, context) {
  if (passphrase.trim().length < 14) throw new Error("Use a passphrase of at least 14 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(passphrase, salt, "encrypt");
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) }, key, encoder.encode(secret)
  );
  return { salt: bufferToBase64(salt), iv: bufferToBase64(iv), data: bufferToBase64(data) };
}

export async function unlock(box, passphrase, context) {
  try {
    const salt = base64ToBuffer(box.salt);
    const iv = base64ToBuffer(box.iv);
    if (salt.byteLength !== 16 || iv.byteLength !== 12 || !passphrase) throw new Error();
    const key = await derive(passphrase, salt, "decrypt");
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: encoder.encode(context) }, key, base64ToBuffer(box.data)
    );
    return new TextDecoder().decode(bytes);
  } catch {
    throw new Error("Incorrect passphrase or damaged key.");
  }
}
