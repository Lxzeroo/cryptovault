import { exportPrivateKey, exportPublicKey, generateRsaKeyPair, importPrivateKey,
  importPublicKey, unwrapAesKey, wrapAesKey } from "./rsa.js";
import { bufferToHex } from "./encoding.js";
import { protect, unlock } from "./protect.js";

const ID = "cryptovault_identity_v2";
const OLD_PUB = "cryptovault_public_key";
const OLD_PRIV = "cryptovault_private_key";

export function identityInfo() {
  try {
    const saved = localStorage.getItem(ID);
    if (saved) return { pub: JSON.parse(saved).pub, protected: true };
    return { pub: localStorage.getItem(OLD_PUB), protected: false };
  } catch {
    // Portable links still work if this browser blocks persistent storage.
    return { pub: null, protected: false };
  }
}

export function exportBackup() {
  const saved = localStorage.getItem(ID);
  if (!saved) throw new Error("Protect your identity before exporting it.");
  return btoa(saved);
}

export async function localPrivateKey(passphrase) {
  const saved = localStorage.getItem(ID);
  if (saved) {
    const { pub, box } = JSON.parse(saved);
    return importPrivateKey(await unlock(box, passphrase, "identity-v2:" + pub));
  }
  const legacy = localStorage.getItem(OLD_PRIV);
  if (legacy) return importPrivateKey(legacy);
  throw new Error("Import the recipient identity on the Send tab first.");
}

export async function saveIdentity(passphrase, backup = "") {
  let pub, priv;
  if (backup) {
    const data = JSON.parse(atob(backup));
    pub = data.pub;
    if (data.v === 2) priv = await unlock(data.box, passphrase, "identity-v2:" + pub);
    else if (!data.v) priv = data.priv; // original unprotected backup
  } else if (localStorage.getItem(OLD_PRIV)) {
    pub = localStorage.getItem(OLD_PUB);
    priv = localStorage.getItem(OLD_PRIV);
  } else {
    if (localStorage.getItem(ID)) throw new Error("Clear the current identity first.");
    const pair = await generateRsaKeyPair();
    pub = await exportPublicKey(pair.publicKey);
    priv = await exportPrivateKey(pair.privateKey);
  }

  // Check the two halves belong together before replacing an existing identity.
  if (typeof pub !== "string" || typeof priv !== "string") throw new Error("Invalid backup.");
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const wrapped = await wrapAesKey(challenge, await importPublicKey(pub));
  const recovered = await unwrapAesKey(wrapped, await importPrivateKey(priv));
  if (bufferToHex(challenge) !== bufferToHex(recovered)) throw new Error("Mismatched keys.");
  const box = await protect(priv, passphrase, "identity-v2:" + pub);
  localStorage.setItem(ID, JSON.stringify({ v: 2, pub, box }));
  localStorage.removeItem(OLD_PRIV);
  localStorage.removeItem(OLD_PUB);
}

export function clearKeyPair() {
  localStorage.removeItem(ID);
  localStorage.removeItem(OLD_PRIV);
  localStorage.removeItem(OLD_PUB);
}
