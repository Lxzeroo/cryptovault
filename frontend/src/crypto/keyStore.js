// Persists the user's RSA keypair in localStorage so it survives a page
// refresh. For a real production product you'd want something sturdier
// (IndexedDB + non-extractable keys, or a hardware-backed keystore) — this
// is deliberately simple for a demo/project scope.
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
