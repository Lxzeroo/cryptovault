import { useEffect, useState } from "react";
import SealBadge from "../components/SealBadge";
import { getOrCreateKeyPair } from "../crypto/keyStore";
import { decryptFile, importAesKeyRaw } from "../crypto/aes";
import { unwrapAesKey } from "../crypto/rsa";
import { sha256Hex } from "../crypto/hash";
import { fetchEncryptedFile } from "../api";

function extractShareId(input) {
  const trimmed = input.trim();
  try {
    const url = new URL(trimmed);
    const fromQuery = url.searchParams.get("share");
    if (fromQuery) return fromQuery;
  } catch {
    // not a URL — treat the raw input as the share id
  }
  return trimmed;
}

export default function ReceivePage() {
  const [privateKey, setPrivateKey] = useState(null);
  const [shareInput, setShareInput] = useState("");
  const [sealState, setSealState] = useState("idle"); // idle | sealing | verified | broken
  const [hash, setHash] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("share");
    if (fromUrl) setShareInput(fromUrl);

    getOrCreateKeyPair().then(({ privateKey }) => setPrivateKey(privateKey));
  }, []);

  async function handleUnseal() {
    const shareId = extractShareId(shareInput);
    if (!shareId) {
      setStatus({ type: "error", message: "share link or id required." });
      return;
    }

    setBusy(true);
    setSealState("sealing");
    setStatus(null);

    try {
      const record = await fetchEncryptedFile(shareId);

      // RSA-OAEP — unwrap the AES key with our private key
      const rawAesKey = await unwrapAesKey(record.wrapped_key, privateKey);
      const aesKey = await importAesKeyRaw(rawAesKey);

      // AES-256-GCM — decrypt; this throws if the ciphertext was tampered with
      const plaintext = await decryptFile(record.ciphertext, record.iv, aesKey);

      // SHA-256 — recompute the hash and compare against what the sender recorded
      const recomputedHash = await sha256Hex(plaintext);
      setHash(recomputedHash);
      const verified = recomputedHash === record.sha256_hash;

      if (!verified) {
        setSealState("broken");
        setStatus({ type: "error", message: "hash mismatch -- integrity check failed." });
        return;
      }

      setSealState("verified");
      setStatus({ type: "success", message: "integrity verified -- downloading..." });

      const blob = new Blob([plaintext]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = record.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setSealState("broken");
      setStatus({ type: "error", message: err.message || "unseal operation failed." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h2>unseal_file.sh</h2>
      <p className="panel-sub">
        rsa private key unwraps the aes key -- aes-256-gcm decrypts locally -- sha-256 confirms integrity
      </p>

      <div className="field">
        <label>share link or id</label>
        <input type="text" value={shareInput} onChange={(e) => setShareInput(e.target.value)} placeholder="paste share link or id" />
      </div>

      <button className="primary" onClick={handleUnseal} disabled={busy || !privateKey}>
        {busy ? "UNSEALING..." : "UNSEAL & DOWNLOAD"}
      </button>

      {status && <div className={`status ${status.type}`} style={{ marginTop: 18 }}>{status.message}</div>}

      {sealState !== "idle" && <SealBadge state={sealState} fingerprint={hash} />}
    </div>
  );
}
