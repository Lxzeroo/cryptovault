import { useEffect, useState } from "react";
import SealBadge from "../components/SealBadge";
import { getOrCreateKeyPair } from "../crypto/keyStore";
import { decryptFile, importAesKeyRaw } from "../crypto/aes";
import { unwrapAesKey } from "../crypto/rsa";
import { sha256Hex } from "../crypto/hash";
import { parseShareUrl, decodeSharePackage, sharePackagePrivateKeyBuffer } from "../crypto/share";
import { fetchEncryptedFile, confirmDownload } from "../api";

// Turns thrown Error codes/messages from the pipeline into the specific,
// non-generic status text the spec calls for -- everything is NOT
// "INTEGRITY_FAIL". Only an actual post-decrypt hash mismatch is.
function classifyError(err) {
  const code = err?.message || "";
  const map = {
    SHARE_PACKAGE_MISSING: "SHARE PACKAGE MISSING -- this link has no client-side key material after '#'.",
    INVALID_SHARE_PACKAGE: "INVALID SHARE PACKAGE -- the share link is malformed or corrupted.",
    KEY_IMPORT_FAILED: "KEY IMPORT FAILED -- the key material could not be imported.",
    RSA_UNWRAP_FAILED: "RSA UNWRAP FAILED -- the AES key could not be unwrapped.",
    AES_DECRYPTION_FAILED: "AES DECRYPTION FAILED -- the ciphertext could not be decrypted (wrong key, or tampered).",
    FILE_EXPIRED: "FILE EXPIRED -- this share has expired.",
    FILE_ALREADY_CONSUMED: "FILE ALREADY CONSUMED -- this burn-after-download file was already downloaded.",
    NOT_FOUND: "SHARE NOT FOUND -- check the link or id and try again.",
  };
  return map[code] || (code || "unseal operation failed.");
}

export default function ReceivePage() {
  const [localPrivateKey, setLocalPrivateKey] = useState(null);
  const [shareInput, setShareInput] = useState("");
  const [sealState, setSealState] = useState("idle"); // idle | sealing | verified | broken
  const [hash, setHash] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("share");
    const currentFragment = window.location.hash ? window.location.hash.slice(1) : "";
    if (fromUrl) {
      setShareInput(currentFragment ? `${window.location.href}` : fromUrl);
    }

    getOrCreateKeyPair().then(({ privateKey }) => setLocalPrivateKey(privateKey));
  }, []);

  async function handleUnseal() {
    const { shareId, fragment } = parseShareUrl(shareInput);
    if (!shareId) {
      setStatus({ type: "error", message: "share link or id required." });
      return;
    }

    setBusy(true);
    setSealState("sealing");
    setHash("");

    if (!fragment) {
      setStatus({
        type: "info",
        message: "legacy share link detected -- no client-side key material in the link. falling back to this browser's local identity, if it matches.",
      });
    }

    try {
      // STEP 1 -- fetch the sealed (still-encrypted) bundle by share id.
      // Note: the id is the only thing sent to the backend; any fragment
      // after '#' never leaves this browser (see api.js / fetchEncryptedFile).
      setStatus({ type: "info", message: "[1/5] fetching sealed file..." });
      let record;
      try {
        record = await fetchEncryptedFile(shareId);
      } catch (err) {
        const msg = (err.message || "").toLowerCase();
        if (msg.includes("expired")) throw new Error("FILE_EXPIRED");
        if (msg.includes("consumed") || msg.includes("burn")) throw new Error("FILE_ALREADY_CONSUMED");
        if (msg.includes("not found")) throw new Error("NOT_FOUND");
        throw err;
      }

      // STEP 2 -- load the RSA private key needed to unwrap the AES key.
      // Prefer the key carried in the share link's fragment (portable,
      // works in any browser); fall back to this browser's local identity
      // only for legacy links that predate the fragment-based scheme.
      setStatus({ type: "info", message: "[2/5] loading client key..." });
      let privateKey;
      if (fragment) {
        let pkg;
        try {
          pkg = decodeSharePackage(fragment);
        } catch {
          throw new Error("INVALID_SHARE_PACKAGE");
        }
        try {
          const pkcs8Buffer = sharePackagePrivateKeyBuffer(pkg);
          privateKey = await importPrivateKeyFromBuffer(pkcs8Buffer);
        } catch {
          throw new Error("KEY_IMPORT_FAILED");
        }
      } else if (localPrivateKey) {
        privateKey = localPrivateKey;
      } else {
        throw new Error("SHARE_PACKAGE_MISSING");
      }

      // STEP 3 -- RSA-OAEP unwrap the AES key.
      setStatus({ type: "info", message: "[3/5] unwrapping AES key (RSA-OAEP)..." });
      let rawAesKey;
      try {
        rawAesKey = await unwrapAesKey(record.wrapped_key, privateKey);
      } catch {
        throw new Error("RSA_UNWRAP_FAILED");
      }
      const aesKey = await importAesKeyRaw(rawAesKey);

      // STEP 4 -- AES-256-GCM decrypt locally. The GCM auth tag check
      // happens inside this call -- tampered ciphertext throws here.
      setStatus({ type: "info", message: "[4/5] decrypting file locally (AES-256-GCM)..." });
      let plaintext;
      try {
        plaintext = await decryptFile(record.ciphertext, record.iv, aesKey);
      } catch {
        throw new Error("AES_DECRYPTION_FAILED");
      }

      // STEP 5 -- SHA-256 verify. Only NOW is a mismatch a real INTEGRITY_FAIL.
      setStatus({ type: "info", message: "[5/5] verifying SHA-256..." });
      const recomputedHash = await sha256Hex(plaintext);
      setHash(recomputedHash);
      const verified = recomputedHash === record.sha256_hash;

      if (!verified) {
        setSealState("broken");
        setStatus({ type: "error", message: "[ERR] INTEGRITY CHECK FAILED -- decrypted file does not match the original SHA-256 hash." });
        return;
      }

      // Only confirm (and thus burn, if applicable) after full verified success.
      await confirmDownload(shareId).catch(() => {
        // Non-fatal: the file already decrypted and verified successfully on
        // this device; a failed confirm call just means burn-after-download
        // bookkeeping didn't update, not a decryption failure.
      });

      setSealState("verified");
      setStatus({
        type: "success",
        message: "[OK] FILE UNSEALED\n[OK] SHA-256 VERIFIED\n[OK] INTEGRITY CONFIRMED",
      });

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
      setStatus({ type: "error", message: `[ERR] ${classifyError(err)}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h2>unseal_file.sh</h2>
      <p className="panel-sub">
        rsa-oaep unwraps the aes key -- aes-256-gcm decrypts locally -- sha-256 confirms integrity
      </p>

      <div className="field">
        <label>share link or id</label>
        <input
          type="text"
          value={shareInput}
          onChange={(e) => setShareInput(e.target.value)}
          placeholder="paste the complete share link (including everything after #)"
        />
      </div>

      <button className="primary" onClick={handleUnseal} disabled={busy}>
        {busy ? "UNSEALING..." : "UNSEAL & DOWNLOAD"}
      </button>

      {status && (
        <div className={`status ${status.type}`} style={{ marginTop: 18, whiteSpace: "pre-line" }}>
          {status.message}
        </div>
      )}

      {sealState !== "idle" && <SealBadge state={sealState} fingerprint={hash} />}
    </div>
  );
}

// Small local helper: rsa.js's importPrivateKey expects base64, but the
// share package gives us a raw ArrayBuffer -- bridge the two without
// changing rsa.js's public API.
async function importPrivateKeyFromBuffer(pkcs8Buffer) {
  return crypto.subtle.importKey(
    "pkcs8",
    pkcs8Buffer,
    { name: "RSA-OAEP", hash: "SHA-256" },
    true,
    ["decrypt"]
  );
}
