// Persists the user's RSA identity keypair in localStorage so it survives a
// page refresh. This is ONLY used for the optional "specific recipient"
// addressed-sharing mode in SendPage -- the default "anyone with link" mode
// uses a fresh per-file ephemeral keypair instead (see crypto/share.js),
// which is what makes plain share links portable across browsers/devices.
//
// For a real production product you'd want something sturdier (IndexedDB +
// non-extractable keys, or a hardware-backed keystore) -- this is
// deliberately simple for a demo/project scope. Export/import lets a person
// carry this identity to another browser manually if they want addressed
// sharing to work there too.
import {
  generateRsaKeyPair,
  exportPublicKey,
  exportPrivateKey,
  importPublicKey,
  importPrivateKey,
} from "./rsa";

const PUB_KEY = "cryptovault_public_key";
const PRIV_KEY = "cryptovault_private_key";

export async function getOrCreateKeyPair() {
  const storedPub = localStorage.getItem(PUB_KEY);
  const storedPriv = localStorage.getItem(PRIV_KEY);

  if (storedPub && storedPriv) {
    const publicKey = await importPublicKey(storedPub);
    const privateKey = await importPrivateKey(storedPriv);
    return { publicKey, privateKey, publicKeyB64: storedPub };
  }

  const { publicKey, privateKey } = await generateRsaKeyPair();
  const publicKeyB64 = await exportPublicKey(publicKey);
  const privateKeyB64 = await exportPrivateKey(privateKey);

  localStorage.setItem(PUB_KEY, publicKeyB64);
  localStorage.setItem(PRIV_KEY, privateKeyB64);

  return { publicKey, privateKey, publicKeyB64 };
}

export function clearKeyPair() {
  localStorage.removeItem(PUB_KEY);
  localStorage.removeItem(PRIV_KEY);
}

/**
 * Export the full identity (public + private key) as a single copyable
 * base64 bundle. RSA-OAEP's private-key (PKCS8) encoding alone can't be
 * used to re-derive the matching public key via Web Crypto, so both halves
 * travel together -- this is what a person pastes into another browser's
 * "IMPORT" field to carry their identity across devices.
 */
export async function exportIdentityPrivateKey() {
  const { publicKeyB64 } = await getOrCreateKeyPair();
  const privateKeyB64 = localStorage.getItem(PRIV_KEY);
  const bundle = { pub: publicKeyB64, priv: privateKeyB64 };
  const json = JSON.stringify(bundle);
  return btoa(unescape(encodeURIComponent(json)));
}

/**
 * Import an identity bundle produced by exportIdentityPrivateKey, restoring
 * both the public and private key so addressed sends (mode: "recipient")
 * work in this browser too. Throws if the bundle is malformed.
 */
export async function importIdentityPrivateKey(bundleB64) {
  let bundle;
  try {
    const json = decodeURIComponent(escape(atob(bundleB64)));
    bundle = JSON.parse(json);
  } catch {
    throw new Error("KEY_IMPORT_FAILED");
  }
  if (!bundle || !bundle.pub || !bundle.priv) {
    throw new Error("KEY_IMPORT_FAILED");
  }

  // Validate both halves actually import as real Web Crypto keys before persisting.
  await importPublicKey(bundle.pub);
  await importPrivateKey(bundle.priv);

  localStorage.setItem(PUB_KEY, bundle.pub);
  localStorage.setItem(PRIV_KEY, bundle.priv);

  return { publicKeyB64: bundle.pub };
}
