import { useState } from "react";
import { identityInfo, saveIdentity, exportBackup, clearKeyPair } from "../crypto/keyStore";

export default function Identity() {
  const [identity, setIdentity] = useState(identityInfo);
  const [backup, setBackup] = useState("");
  const [phrase, setPhrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  async function manage(action) {
    setStatus(null);
    setBusy(true);
    try {
      if (action === "export") {
        await navigator.clipboard.writeText(exportBackup());
        setStatus("Encrypted backup copied. Keep your passphrase separately.");
        return;
      }
      if (identity.pub && (action === "clear" || backup.trim()) &&
          !window.confirm("Replace or remove this identity? Without a backup you will lose access to its files.")) return;
      if (action === "clear") clearKeyPair();
      else await saveIdentity(phrase, backup.trim());
      setIdentity(identityInfo());
      setBackup(""); setPhrase(""); setRepeat("");
      setStatus(action === "clear" ? "Local identity removed." : "Identity protected. Save an encrypted backup.");
    } catch {
      setStatus(action === "export" ? "Could not copy the backup." :
        "Could not save identity. Check your backup, passphrase and browser storage.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="panel" open={Boolean(identity.pub && !identity.protected)}>
      <summary>Recipient identity {identity.protected ? " / protected" : ""}</summary>
      <p className="panel-sub">Only needed to receive files addressed to you. Keep an encrypted backup. A lost passphrase cannot be recovered.</p>
      {identity.pub && !identity.protected &&
        <div className="status info">Your old private key is unprotected. Set a passphrase below to protect it in this browser.</div>}
      {identity.pub && <div className="field">
        <label htmlFor="pub">your public key · share this with senders</label>
        <textarea id="pub" rows={3} readOnly value={identity.pub} onFocus={e => e.target.select()} />
        <div className="actions">
          {identity.protected && <button className="ghost" disabled={busy} onClick={() => manage("export")}>Copy encrypted backup</button>}
          <button className="ghost" disabled={busy} onClick={() => manage("clear")}>Clear identity</button>
        </div>
      </div>}
      <div className="field">
        <label htmlFor="backup">import a backup · optional</label>
        <input id="backup" autoComplete="off" type="password" maxLength={24000}
          value={backup} onChange={e => setBackup(e.target.value)} />
      </div>
      {(!identity.protected || backup.trim()) && <>
        <div className="field">
          <label htmlFor="phrase">identity passphrase · 14+ characters · use the original for encrypted backups</label>
          <input id="phrase" autoComplete="new-password" type="password" value={phrase} onChange={e => setPhrase(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="repeat">confirm passphrase</label>
          <input id="repeat" autoComplete="new-password" type="password" value={repeat} onChange={e => setRepeat(e.target.value)} />
        </div>
        <button className="primary" disabled={busy || phrase.trim().length < 14 || repeat !== phrase} onClick={() => manage("save")}>
          {backup.trim() ? "Import identity" : identity.pub ? "Protect existing identity" : "Create identity"}
        </button>
      </>}
      {status && <div className="status info" role="status">{status}</div>}
    </details>
  );
}
