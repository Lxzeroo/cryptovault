import { useEffect, useState } from "react";
import FileDrop from "../components/FileDrop";
import SealBadge from "../components/SealBadge";
import { getOrCreateKeyPair, exportIdentityPrivateKey, importIdentityPrivateKey, clearKeyPair } from "../crypto/keyStore";
import { generateAesKey, encryptFile, exportAesKeyRaw } from "../crypto/aes";
import { generateRsaKeyPair, importPublicKey, wrapAesKey, exportPrivateKey as exportRsaPrivateKey } from "../crypto/rsa";
import { sha256Hex } from "../crypto/hash";
import { createSharePackage, buildShareUrl } from "../crypto/share";
import { uploadEncryptedFile } from "../api";

export default function SendPage() {
  // "anyone" (default): a fresh RSA keypair is generated per file and its
  // private key is embedded in the share link's URL fragment -- so any
  // browser that opens the complete link can decrypt, with no dependency
  // on a keypair stored in any particular browser's localStorage.
  //
  // "recipient": the old addressed-sharing mode -- paste someone's public
  // key (their persistent identity, from the Identity panel below) and
  // only a browser holding the matching private key can unwrap it. Not
  // portable by link alone; kept for addressed/identity-based sharing.
  const [mode, setMode] = useState("anyone");

  const [myPublicKeyB64, setMyPublicKeyB64] = useState("");
  const [receiverKeyInput, setReceiverKeyInput] = useState("");
  const [importText, setImportText] = useState("");
  const [file, setFile] = useState(null);
  const [burnAfterDownload, setBurnAfterDownload] = useState(false);
  const [sealState, setSealState] = useState("idle");
  const [hash, setHash] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getOrCreateKeyPair().then(({ publicKeyB64 }) => {
      setMyPublicKeyB64(publicKeyB64);
      setReceiverKeyInput(publicKeyB64);
    });
  }, []);

  async function handleSeal() {
    if (!file) {
      setStatus({ type: "error", message: "no file selected." });
      return;
    }
    if (mode === "recipient" && !receiverKeyInput.trim()) {
      setStatus({ type: "error", message: "recipient public key required." });
      return;
    }

    setBusy(true);
    setSealState("sealing");
    setStatus({ type: "info", message: "encrypting file locally (AES-256-GCM)..." });
    setShareUrl("");

    try {
      // 1. AES-256-GCM -- encrypt the file locally
      const aesKey = await generateAesKey();
      const { ciphertext, iv, plaintextBuffer } = await encryptFile(file, aesKey);

      // 3. SHA-256 -- fingerprint the ORIGINAL plaintext, before it ever left the browser
      const fileHash = await sha256Hex(plaintextBuffer);
      setHash(fileHash);

      const rawAesKey = await exportAesKeyRaw(aesKey);
      let sharePackage = null;
      let wrappedKey;

      if (mode === "anyone") {
        setStatus({ type: "info", message: "generating one-time RSA-OAEP keypair for this file..." });
        // 2. RSA-OAEP -- a fresh keypair, used for THIS FILE ONLY. The public
        // half wraps the AES key; the private half goes only into the URL
        // fragment below, never to the server.
        const { publicKey, privateKey } = await generateRsaKeyPair();
        wrappedKey = await wrapAesKey(rawAesKey, publicKey);
        const privateKeyBuffer = await exportRsaPrivateKey(privateKey).then((b64) => {
          // exportPrivateKey returns base64; share.js wants a raw buffer,
          // so decode it back -- keeps rsa.js's export API unchanged.
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return bytes.buffer;
        });
        sharePackage = createSharePackage(privateKeyBuffer);
      } else {
        setStatus({ type: "info", message: "wrapping AES key with recipient's public key..." });
        // 2. RSA-OAEP -- wrap with the pasted recipient identity key. No
        // fragment secret: the recipient already holds the matching
        // private key locally (their own Identity panel).
        const receiverPublicKey = await importPublicKey(receiverKeyInput.trim());
        wrappedKey = await wrapAesKey(rawAesKey, receiverPublicKey);
      }

      setStatus({ type: "info", message: "uploading ciphertext..." });
      const res = await uploadEncryptedFile({
        filename: file.name,
        ciphertext,
        iv,
        wrapped_key: wrappedKey,
        sha256_hash: fileHash,
        burn_after_download: burnAfterDownload,
        expiry_hours: 24,
      });

      setShareUrl(buildShareUrl(res.share_id, sharePackage));
      setSealState("sealed");
      setStatus({ type: "success", message: "sealed & uploaded -- server received ciphertext only." });
    } catch (err) {
      setSealState("idle");
      setStatus({ type: "error", message: err.message || "seal operation failed." });
    } finally {
      setBusy(false);
    }
  }

  async function handleExportIdentity() {
    const text = await exportIdentityPrivateKey();
    await navigator.clipboard.writeText(text);
    setStatus({ type: "success", message: "identity private key copied -- store it somewhere safe." });
  }

  async function handleImportIdentity() {
    if (!importText.trim()) {
      setStatus({ type: "error", message: "paste an exported identity key first." });
      return;
    }
    try {
      const { publicKeyB64 } = await importIdentityPrivateKey(importText.trim());
      setMyPublicKeyB64(publicKeyB64);
      setImportText("");
      setStatus({ type: "success", message: "identity imported." });
    } catch {
      setStatus({ type: "error", message: "KEY IMPORT FAILED -- the pasted identity key is invalid." });
    }
  }

  async function handleClearIdentity() {
    clearKeyPair();
    const { publicKeyB64 } = await getOrCreateKeyPair();
    setMyPublicKeyB64(publicKeyB64);
    setStatus({ type: "info", message: "local identity cleared -- a new keypair was generated." });
  }

  return (
    <div>
      <div className="panel">
        <h2>identity.pub</h2>
        <p className="panel-sub">persistent per-browser RSA-OAEP identity -- only needed for addressed sharing</p>
        <div className="key-chip">
          <span className="label">public key -- share so others can address files to you</span>
        </div>
        <div className="field" style={{ marginTop: 10 }}>
          <textarea rows={3} readOnly value={myPublicKeyB64} onFocus={(e) => e.target.select()} />
        </div>
        <div className="field">
          <label>import identity (paste an exported identity bundle)</label>
          <textarea rows={2} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="paste exported identity bundle" />
        </div>
        <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
          <button className="ghost" onClick={handleExportIdentity}>EXPORT PRIVATE KEY</button>
          <button className="ghost" onClick={handleImportIdentity}>IMPORT</button>
          <button className="ghost" onClick={handleClearIdentity}>CLEAR</button>
        </div>
      </div>

      <div className="panel">
        <h2>seal_file.sh</h2>
        <p className="panel-sub">AES-256-GCM encrypts -- RSA-OAEP wraps the key -- SHA-256 fingerprints</p>

        <div className="field">
          <FileDrop file={file} onFile={setFile} />
        </div>

        <div className="field">
          <label>share mode</label>
          <div style={{ display: "flex", gap: 10 }}>
            <button
              className={mode === "anyone" ? "primary" : "ghost"}
              style={{ flex: 1 }}
              onClick={() => setMode("anyone")}
              type="button"
            >
              ANYONE WITH LINK
            </button>
            <button
              className={mode === "recipient" ? "primary" : "ghost"}
              style={{ flex: 1 }}
              onClick={() => setMode("recipient")}
              type="button"
            >
              SPECIFIC RECIPIENT
            </button>
          </div>
        </div>

        {mode === "anyone" ? (
          <div className="status info" style={{ marginBottom: 18 }}>
            a one-time keypair is generated for this file. its private key travels only in the share
            link's url fragment -- never uploaded, works in any browser that opens the complete link.
          </div>
        ) : (
          <div className="field">
            <label>recipient's rsa public key</label>
            <textarea rows={3} value={receiverKeyInput} onChange={(e) => setReceiverKeyInput(e.target.value)} />
          </div>
        )}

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

        {shareUrl && (
          <>
            <div className="field" style={{ marginTop: 8 }}>
              <label>share link</label>
              <div className="share-link">
                <input type="text" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
                <button className="ghost" onClick={() => navigator.clipboard.writeText(shareUrl)}>
                  COPY
                </button>
                <button className="ghost" onClick={() => window.open(shareUrl, "_blank")}>
                  OPEN
                </button>
              </div>
            </div>
            <div className="status info">
              anyone with this complete link can decrypt the file -- the server never received your
              plaintext file or private key. keep the complete link (including everything after #) private.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
