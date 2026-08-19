import { useEffect, useState } from "react";
import FileDrop from "../components/FileDrop";
import SealBadge from "../components/SealBadge";
import { getOrCreateKeyPair } from "../crypto/keyStore";
import { generateAesKey, encryptFile, exportAesKeyRaw } from "../crypto/aes";
import { importPublicKey, wrapAesKey } from "../crypto/rsa";
import { sha256Hex } from "../crypto/hash";
import { uploadEncryptedFile } from "../api";

export default function SendPage() {
  const [myPublicKeyB64, setMyPublicKeyB64] = useState("");
  const [receiverKeyInput, setReceiverKeyInput] = useState("");
  const [file, setFile] = useState(null);
  const [burnAfterDownload, setBurnAfterDownload] = useState(false);
  const [sealState, setSealState] = useState("idle"); // idle | sealing | sealed
  const [hash, setHash] = useState("");
  const [shareId, setShareId] = useState("");
  const [status, setStatus] = useState(null); // { type, message }
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getOrCreateKeyPair().then(({ publicKeyB64 }) => {
      setMyPublicKeyB64(publicKeyB64);
      setReceiverKeyInput(publicKeyB64); // default: self-send, for a quick end-to-end test
    });
  }, []);

  async function handleSeal() {
    if (!file) {
      setStatus({ type: "error", message: "no file selected." });
      return;
    }
    if (!receiverKeyInput.trim()) {
      setStatus({ type: "error", message: "receiver public key required." });
      return;
    }

    setBusy(true);
    setSealState("sealing");
    setStatus(null);
    setShareId("");

    try {
      // 1. AES-256-GCM — encrypt the file locally
      const aesKey = await generateAesKey();
      const { ciphertext, iv, plaintextBuffer } = await encryptFile(file, aesKey);

      // 3. SHA-256 — fingerprint the ORIGINAL plaintext, before it ever left the browser
      const fileHash = await sha256Hex(plaintextBuffer);
      setHash(fileHash);

      // 2. RSA-OAEP — wrap the AES key with the receiver's public key
      const receiverPublicKey = await importPublicKey(receiverKeyInput.trim());
      const rawAesKey = await exportAesKeyRaw(aesKey);
      const wrappedKey = await wrapAesKey(rawAesKey, receiverPublicKey);

      const res = await uploadEncryptedFile({
        filename: file.name,
        ciphertext,
        iv,
        wrapped_key: wrappedKey,
        sha256_hash: fileHash,
        burn_after_download: burnAfterDownload,
        expiry_hours: 24,
      });

      setShareId(res.share_id);
      setSealState("sealed");
      setStatus({ type: "success", message: "sealed & uploaded -- server received ciphertext only." });
    } catch (err) {
      setSealState("idle");
      setStatus({ type: "error", message: err.message || "seal operation failed." });
    } finally {
      setBusy(false);
    }
  }

  const shareLink = shareId ? `${window.location.origin}${window.location.pathname}?share=${shareId}` : "";

  return (
    <div>
      <div className="panel">
        <h2>identity.pub</h2>
        <p className="panel-sub">generated once per browser -- RSA-OAEP 2048-bit -- kept local</p>
        <div className="key-chip">
          <span className="label">public key -- share so others can send to you</span>
        </div>
        <div className="field" style={{ marginTop: 10 }}>
          <textarea rows={3} readOnly value={myPublicKeyB64} onFocus={(e) => e.target.select()} />
        </div>
      </div>

      <div className="panel">
        <h2>seal_file.sh</h2>
        <p className="panel-sub">AES-256-GCM encrypts -- RSA-OAEP wraps the key -- SHA-256 fingerprints</p>

        <div className="field">
          <FileDrop file={file} onFile={setFile} />
        </div>

        <div className="field">
          <label>receiver's rsa public key (defaults to yours, self-test)</label>
          <textarea rows={3} value={receiverKeyInput} onChange={(e) => setReceiverKeyInput(e.target.value)} />
        </div>

        <div className="checkbox-row">
          <input
            type="checkbox"
            id="burn"
            checked={burnAfterDownload}
            onChange={(e) => setBurnAfterDownload(e.target.checked)}
          />
          <label htmlFor="burn">burn after first download</label>
        </div>

        <button className="primary" onClick={handleSeal} disabled={busy}>
          {busy ? "SEALING..." : "SEAL & UPLOAD"}
        </button>

        {status && <div className={`status ${status.type}`} style={{ marginTop: 18 }}>{status.message}</div>}

        {sealState !== "idle" && <SealBadge state={sealState} fingerprint={hash} />}

        {shareId && (
          <div className="field" style={{ marginTop: 8 }}>
            <label>share link</label>
            <div className="share-link">
              <input type="text" readOnly value={shareLink} onFocus={(e) => e.target.select()} />
              <button className="ghost" onClick={() => navigator.clipboard.writeText(shareLink)}>
                COPY
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
