import { useState } from "react";
import SealBadge from "../components/SealBadge";
import { localPrivateKey, identityInfo } from "../crypto/keyStore";
import { parseShareUrl, unseal } from "../crypto/share";
import { fetchEncryptedFile, confirmDownload } from "../api";

export default function ReceivePage({ initialLink }) {
  const [input, setInput] = useState(initialLink);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  let link;
  try { link = parseShareUrl(input); } catch { /* allow partial input */ }
  const addressed = link && !link.key && !link.box;
  const needsPassword = link?.box || (addressed && identityInfo().protected);

  async function download() {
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
      const url = URL.createObjectURL(new Blob([file.bytes], { type: "application/octet-stream" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setPassword("");
      setStatus({ type: "success", hash: file.hash,
        message: "Verified " + file.name + ". Download started." + (record.burn ? " Share deleted." : "") });
    } catch (err) {
      setStatus({ type: "error", message: err.message || "File could not be opened." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h2>unseal_file.sh</h2>
      <p className="panel-sub">Only open files from senders you trust. A verified hash checks the file contents, not the sender.</p>
      <div className="field">
        <label htmlFor="incoming">share link</label>
        <input id="incoming" type="text" value={input} spellCheck={false} autoComplete="off"
          disabled={busy} maxLength={16384} placeholder="paste the complete link, including the # fragment"
          onChange={e => { setInput(e.target.value); setPassword(""); setStatus(null); }} />
      </div>
      {addressed && <div className="status info">This link needs the matching recipient identity. Manage identities on the Send tab.</div>}
      {needsPassword && <div className="field">
        <label htmlFor="unlock">{addressed ? "identity passphrase" : "share passphrase"}</label>
        <input id="unlock" type="password" autoComplete="off" value={password}
          disabled={busy} onChange={e => setPassword(e.target.value)} />
      </div>}
      <button className="primary" onClick={download} disabled={busy || !input.trim() || (Boolean(needsPassword) && !password)}>
        {busy ? "UNSEALING..." : "UNSEAL & DOWNLOAD"}
      </button>
      {status && <div role="status" className={"status " + status.type}>{status.message}</div>}
      {status?.hash && <SealBadge state="verified" fingerprint={status.hash} />}
    </div>
  );
}
