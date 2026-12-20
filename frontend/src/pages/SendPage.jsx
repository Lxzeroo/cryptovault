import { useState } from "react";
import FileDrop from "../components/FileDrop";
import Identity from "../components/Identity";
import SealBadge from "../components/SealBadge";
import { seal, buildShareUrl, MAX_FILE } from "../crypto/share";
import { uploadEncryptedFile, revokeShare } from "../api";

export default function SendPage() {
  const [mode, setMode] = useState("link");
  const [recipient, setRecipient] = useState("");
  const [phrase, setPhrase] = useState("");
  const [file, setFile] = useState(null);
  const [burn, setBurn] = useState(false);
  const [hours, setHours] = useState(24);
  const [result, setResult] = useState(null);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const ready = file && file.size <= MAX_FILE &&
    (mode !== "protected" || phrase.trim().length >= 14) &&
    (mode !== "recipient" || recipient.trim());

  async function upload() {
    if (!ready) return;
    setBusy(true);
    setStatus({ type: "info", message: "Encrypting file and metadata locally…" });
    try {
      const { payload, link, hash } = await seal(file, {
        burn, hours, recipient: mode === "recipient" ? recipient.trim() : "",
        passphrase: mode === "protected" ? phrase : "",
      });
      setStatus({ type: "info", message: "Uploading encrypted file…" });
      const res = await uploadEncryptedFile(payload);
      setResult({ url: buildShareUrl(res.share_id, link), hash,
        expires: new Date(res.expires_at).toLocaleString() });
      setCode(res.share_id + "." + res.revoke_token);
      setPhrase("");
      setStatus(null);
    } catch (err) {
      setStatus({ type: "error", message: err.name === "DataError" ? "Check the recipient public key." : err.message });
    } finally {
      setBusy(false);
    }
  }

  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus({ type: "success", message });
    } catch {
      setStatus({ type: "error", message: "Clipboard unavailable. Select and copy the text manually." });
    }
  }

  async function revoke() {
    const input = code.trim();
    if (!/^[\w-]{32}\.[0-9a-f]{64}$/.test(input)) {
      setStatus({ type: "error", message: "Enter a valid sender revocation code." });
      return;
    }
    if (!window.confirm("Permanently delete this share from the vault?")) return;
    setBusy(true);
    try {
      const [id, token] = input.split(".");
      await revokeShare(id, token);
      setCode(""); setResult(null);
      setStatus({ type: "success", message: "Share revoked. Recipients keep existing downloads." });
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="panel">
        <h2>{result ? "share_ready" : "seal_file.sh"}</h2>
        {result ? <>
          <div className="field">
            <label htmlFor="outgoing">private share link · expires {result.expires}</label>
            <div className="share-link">
              <input id="outgoing" type="text" readOnly value={result.url} onFocus={e => e.target.select()} />
              <button className="ghost" onClick={() => copy(result.url, "Share link copied.")}>Copy link</button>
              <a href={result.url} target="_blank" rel="noopener noreferrer">Open</a>
            </div>
          </div>
          <div className="status info">
            {mode === "protected" ? "Send the passphrase separately." : mode === "link"
              ? "Anyone with the full link can open this file." : "Only the matching recipient identity can open this file."}
            {burn && " The app requests deletion after successful verification."}
          </div>
          <SealBadge state="sealed" fingerprint={result.hash} />
          <button className="primary" disabled={busy} onClick={() => {
            setResult(null); setFile(null); setCode(""); setStatus(null);
          }}>Send another file</button>
        </> : <fieldset disabled={busy}>
          <div className="field">
            <FileDrop file={file} onFile={value => { if (!busy) { setFile(value); setStatus(null); } }} />
            {file?.size > MAX_FILE && <div className="status error">Choose a file up to 10 MiB.</div>}
          </div>
          <div className="field">
            <label htmlFor="mode">who can open this file?</label>
            <select id="mode" value={mode} onChange={e => { setMode(e.target.value); setPhrase(""); }}>
              <option value="link">Anyone with the complete link</option>
              <option value="protected">Link + passphrase</option>
              <option value="recipient">Specific recipient with a public key</option>
            </select>
          </div>
          {mode === "recipient" && <div className="field">
            <label htmlFor="recipient">recipient public key · verify it directly with the recipient first</label>
            <textarea id="recipient" rows={3} maxLength={2048} value={recipient} onChange={e => setRecipient(e.target.value)} />
          </div>}
          {mode === "protected" && <div className="field">
            <label htmlFor="secret">share passphrase · 14+ characters · send separately</label>
            <input id="secret" type="password" autoComplete="new-password" value={phrase} onChange={e => setPhrase(e.target.value)} />
          </div>}
          <div className="field">
            <label htmlFor="expiry">expire after</label>
            <select id="expiry" value={hours} onChange={e => setHours(Number(e.target.value))}>
              <option value="1">1 hour</option><option value="6">6 hours</option>
              <option value="24">24 hours</option><option value="72">3 days</option><option value="168">7 days</option>
            </select>
          </div>
          <div className="checkbox-row">
            <input type="checkbox" id="burn" checked={burn} onChange={e => setBurn(e.target.checked)} />
            <label htmlFor="burn">delete after first verified open · recipients can keep copies</label>
          </div>
          <button className="primary" onClick={upload} disabled={busy || !ready}>
            {busy ? "SEALING…" : "SEAL & UPLOAD"}
          </button>
        </fieldset>}
        {status && <div role="status" className={"status " + status.type}>{status.message}</div>}
      </div>
      <details className="panel" open={Boolean(result)}>
        <summary>Sender controls / revoke a share</summary>
        <div className="field">
          <label htmlFor="code">private revocation code · save separately before leaving · never send to the recipient</label>
          <input id="code" type="text" autoComplete="off" spellCheck={false} value={code}
            readOnly={Boolean(result)} onChange={e => setCode(e.target.value)} onFocus={e => e.target.select()} />
          <div className="actions">
            {result && <button className="ghost" onClick={() => copy(code, "Sender code copied. Keep it private.")}>Copy code</button>}
            <button className="ghost danger" disabled={busy || !code.trim()} onClick={revoke}>Revoke share</button>
          </div>
        </div>
      </details>
      <Identity />
    </>
  );
}
