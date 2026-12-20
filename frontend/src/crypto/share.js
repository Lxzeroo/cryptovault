import { base64ToBuffer, bufferToBase64, bufferToHex } from "./encoding.js";
import { encryptFile, decryptFile, generateAesKey, exportAesKeyRaw, importAesKeyRaw } from "./aes.js";
import { exportPrivateKey, generateRsaKeyPair, importPrivateKey, importPublicKey,
  unwrapAesKey, wrapAesKey } from "./rsa.js";
import { sha256Hex } from "./hash.js";
import { protect, unlock } from "./protect.js";

export const MAX_FILE = 100_000_000;
export const FILE_LIMIT_LABEL = "100 MB";
const INLINE_FILE_LIMIT = 10 * 1024 * 1024;
const encoder = new TextEncoder();
const randomToken = () => bufferToHex(crypto.getRandomValues(new Uint8Array(32)));
const digest = (value) => sha256Hex(encoder.encode(value));
const isToken = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const fromUrl = (s) => s.replace(/-/g, "+").replace(/_/g, "/");
const toUrl = (s) => s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Everything after # stays out of the initial HTTP request. The application
// sends only the read token, as a bearer credential, to retrieve ciphertext.
export function buildShareUrl(shareId, link) {
  const base = window.location.origin + window.location.pathname;
  return base + "#cv2=" + toUrl(btoa(JSON.stringify({ ...link, shareId })));
}

export function parseShareUrl(input) {
  try {
    if (input.length > 16384) throw new Error();
    const [base, fragment, extra] = input.trim().split("#");
    if (extra !== undefined) throw new Error();
    if (fragment?.startsWith("cv2=")) {
      const { shareId, token, fingerprint, key, box } = JSON.parse(atob(fromUrl(fragment.slice(4))));
      if (typeof shareId !== "string" || !/^[\w-]{32}$/.test(shareId) ||
          !isToken(token) || !isToken(fingerprint) || (key && box) ||
          (key && typeof key !== "string")) throw new Error();
      return { version: 2, shareId, token, fingerprint, key, box };
    }
    const shareId = new URL(base, window.location.origin).searchParams.get("share") || base;
    if (!/^[\w-]{16}$/.test(shareId)) throw new Error();
    if (!fragment) return { version: 1, shareId };
    const legacy = JSON.parse(atob(fromUrl(fragment)));
    if (legacy?.v !== 1 || !legacy.key) throw new Error();
    return { version: 1, shareId, key: fromUrl(legacy.key) };
  } catch {
    throw new Error("Paste the complete share link, including everything after #.");
  }
}

export async function seal(file, { recipient, passphrase, burn, hours }) {
  if (file.size > MAX_FILE) throw new Error("Choose a file up to " + FILE_LIMIT_LABEL + ".");
  const hash = await sha256Hex(await file.arrayBuffer());
  const proof = burn ? randomToken() : null;
  const header = encoder.encode(JSON.stringify({ name: file.name, hash, proof }));
  if (header.length > 4092) throw new Error("File name is too long.");
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.length);
  const aes = await generateAesKey();
  const { ciphertext, iv } = await encryptFile(new Blob([length, header, file]), aes, { binary: true });
  const link = { token: randomToken(), fingerprint: await sha256Hex(ciphertext) };
  let publicKey;
  if (recipient) {
    publicKey = await importPublicKey(recipient);
  } else {
    const pair = await generateRsaKeyPair();
    publicKey = pair.publicKey;
    const key = await exportPrivateKey(pair.privateKey);
    if (passphrase) link.box = await protect(key, passphrase, "share-v2");
    else link.key = key;
  }
  const wrapped_key = await wrapAesKey(await exportAesKeyRaw(aes), publicKey);
  const payload = { ciphertext: file.size > INLINE_FILE_LIMIT ? ciphertext : bufferToBase64(ciphertext),
    iv, wrapped_key, read_hash: await digest(link.token),
    burn_hash: proof && await digest(proof), expiry_hours: hours };
  return { payload, link, hash };
}

export async function unseal(record, link, passphrase, getIdentity) {
  if (record.version !== link.version) throw new Error("Share format mismatch.");
  const ciphertext = typeof record.ciphertext === "string"
    ? base64ToBuffer(record.ciphertext) : record.ciphertext;
  if (link.version === 2 && await sha256Hex(ciphertext) !== link.fingerprint) {
    throw new Error("The encrypted file does not match this link.");
  }
  const key = link.box ? await unlock(link.box, passphrase, "share-v2") : link.key;
  const privateKey = key ? await importPrivateKey(key) : await getIdentity(passphrase);
  let bytes;
  try {
    const raw = await unwrapAesKey(record.wrapped_key, privateKey);
    bytes = await decryptFile(ciphertext, record.iv, await importAesKeyRaw(raw));
  } catch {
    throw new Error("Wrong recipient identity or damaged file.");
  }

  let { filename: name, sha256_hash: hash } = record;
  let proof = null;
  if (record.version === 2) {
    const n = new DataView(bytes).getUint32(0);
    if (n > 4092 || n + 4 > bytes.byteLength) throw new Error("Invalid file header.");
    ({ name, hash, proof } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, n))));
    if (record.burn ? !isToken(proof) : proof !== null) throw new Error("Invalid deletion policy.");
    bytes = new Uint8Array(bytes, 4 + n);
  }
  if (typeof name !== "string" || await sha256Hex(bytes) !== hash) throw new Error("Integrity check failed.");
  const safeName = name.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, "_").trim();
  return { bytes, name: safeName || "download", hash, proof };
}
