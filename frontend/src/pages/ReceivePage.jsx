import { useEffect, useState } from "react";
import { DownloadSimpleIcon, InfoIcon, LinkSimpleIcon } from "@phosphor-icons/react";
import SealBadge from "../components/SealBadge";
import PassphraseInput from "../components/PassphraseInput";
import { localPrivateKey, identityInfo } from "../crypto/keyStore";
import { parseShareUrl, unseal } from "../crypto/share";
import { fetchEncryptedFile, confirmDownload } from "../api";
import { isAndroidApp, saveOnAndroid } from "../android";

export default function ReceivePage({ initialLink, onManageIdentity }) {
  const [input, setInput] = useState(initialLink);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState(null);
  const [savedFile, setSavedFile] = useState(null);
  const [busy, setBusy] = useState(false);
  let link;
  try { link = parseShareUrl(input); } catch { /* allow partial input */ }
  const addressed = link && !link.key && !link.box;
  const needsPassword = link?.box || (addressed && identityInfo().protected);

  useEffect(() => {
    if (savedFile?.url) return () => URL.revokeObjectURL(savedFile.url);
  }, [savedFile]);

  async function saveAndroidFile(file) {
    const saved = await saveOnAndroid(file);
    setStatus({ type: saved ? "success" : "info", hash: file.hash,
      message: (saved ? "Saved " + file.name + "." : "Save cancelled. You can try again.")
        + (file.burn ? " Share deleted." : "") });
    if (saved) setSavedFile(null);
  }

  async function retryAndroidSave() {
    setBusy(true);
    try {
      await saveAndroidFile(savedFile);
    } catch (error) {
      setStatus({ type: "error", message: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function download(event) {
    event.preventDefault();
    if (busy) return;
    setShowPassword(false);
    setBusy(true);
    try {
      const parsed = parseShareUrl(input);
      setStatus({ type: "info", message: "Fetching and verifying the encrypted file…" });
      const record = await fetchEncryptedFile(parsed);
      const file = await unseal(record, parsed, password, localPrivateKey);
      if (record.burn) {
        setStatus({ type: "info", message: "Confirming deletion before download…" });
        await confirmDownload(parsed.shareId, file.proof);
      }
      if (isAndroidApp) {
        const verified = { bytes: file.bytes, name: file.name, hash: file.hash, burn: record.burn };
        setSavedFile(verified);
        setPassword("");
        await saveAndroidFile(verified);
        return;
      }
      const url = URL.createObjectURL(new Blob([file.bytes], { type: "application/octet-stream" }));
      setSavedFile({ url, name: file.name });
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setPassword("");
      setStatus({ type: "success", hash: file.hash,
        message: "Verified " + file.name + "." + (record.burn ? " Share deleted." : "") });
    } catch (err) {
      setStatus({ type: "error", message: err.message || "File could not be opened." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="work-card receive-card" aria-label="Decrypt a file">
      <form onSubmit={download}>
        <div className="field">
          <label htmlFor="incoming">Share link</label>
          <div className="icon-input">
            <LinkSimpleIcon size={20} aria-hidden="true" />
            <input id="incoming" type="text" value={input} spellCheck={false} autoComplete="off"
              disabled={busy} maxLength={16384} placeholder="Paste your Linkloom link" aria-describedby="link-hint"
              onChange={e => {
                setInput(e.target.value);
                setPassword("");
                setShowPassword(false);
                setStatus(null);
                setSavedFile(null);
              }} />
          </div>
          <p id="link-hint" className="field-hint">Include everything after the # in the link.</p>
        </div>
        {addressed && <p className="notice info">This file needs the matching recipient identity.
          {" "}<button type="button" className="text-button" onClick={onManageIdentity}>Manage identity</button>
        </p>}
        {needsPassword && <div className="field">
          <label htmlFor="unlock">{addressed ? "Identity passphrase" : "Share passphrase"}</label>
          <PassphraseInput id="unlock" autoComplete="off" value={password}
            visible={showPassword} onVisibilityChange={setShowPassword}
            disabled={busy} onChange={e => setPassword(e.target.value)} />
        </div>}
        <button className="primary action-button" type="submit" disabled={busy || !input.trim() || (Boolean(needsPassword) && !password)}>
          {busy ? "Opening file…" : "Decrypt and download"} <DownloadSimpleIcon size={19} aria-hidden="true" />
        </button>
        {status && <p role="status" className={"notice " + status.type}>{status.message}</p>}
        {savedFile && (isAndroidApp
          ? <button type="button" className="secondary save-file" disabled={busy} onClick={retryAndroidSave}>
            <DownloadSimpleIcon size={19} aria-hidden="true" /> Save file
          </button>
          : <div className="field">
          <a className="secondary save-file" href={savedFile.url} download={savedFile.name}>
            <DownloadSimpleIcon size={19} aria-hidden="true" /> Save file
          </a>
          <p className="field-hint">Use this if the download didn’t start.</p>
        </div>)}
        {status?.hash && <SealBadge fingerprint={status.hash} />}
      </form>
      <p className="safety-note"><InfoIcon size={19} aria-hidden="true" /> Only download files you were expecting from someone you trust.</p>
    </section>
  );
}
