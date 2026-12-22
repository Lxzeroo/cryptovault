import { useEffect, useRef, useState } from "react";
import {
  ArrowRightIcon, ArrowSquareOutIcon, CaretDownIcon, CheckCircleIcon, CopyIcon,
  KeyIcon, LinkSimpleIcon, LockKeyIcon, SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import FileDrop from "../components/FileDrop";
import Identity from "../components/Identity";
import PassphraseInput from "../components/PassphraseInput";
import SealBadge from "../components/SealBadge";
import { seal, buildShareUrl, FILE_LIMIT_LABEL, MAX_FILE } from "../crypto/share";
import { uploadEncryptedFile, revokeShare } from "../api";
import { copyText, getAndroidPreference, isAndroidApp, setAndroidPreference, shareOnAndroid } from "../android";

const TERMS_PREFERENCE = "linkloom-accepted-terms-1";

const modes = [
  { id: "link", label: "Anyone with the link", Icon: LinkSimpleIcon },
  { id: "protected", label: "Link + passphrase", Icon: LockKeyIcon },
  { id: "recipient", label: "Specific recipient", Icon: KeyIcon },
];
const expiryChoices = [
  [1, "1 hour"], [6, "6 hours"], [24, "24 hours"], [72, "3 days"], [168, "7 days"],
];

export default function SendPage({ identityRequest }) {
  const [mode, setMode] = useState("link");
  const [recipient, setRecipient] = useState("");
  const [phrase, setPhrase] = useState("");
  const [showPhrase, setShowPhrase] = useState(false);
  const [file, setFile] = useState(null);
  const [burn, setBurn] = useState(false);
  const [hours, setHours] = useState(24);
  const [result, setResult] = useState(null);
  const [code, setCode] = useState("");
  const [status, setStatus] = useState(null);
  const [senderStatus, setSenderStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(() => !isAndroidApp || getAndroidPreference(TERMS_PREFERENCE));
  const resultHeading = useRef(null);

  const tooBig = file && file.size > MAX_FILE;
  const ready = file && !tooBig && acceptedTerms &&
    (mode !== "protected" || phrase.trim().length >= 14) &&
    (mode !== "recipient" || recipient.trim());

  useEffect(() => { if (result) resultHeading.current?.focus(); }, [result]);

  async function upload(event) {
    event.preventDefault();
    if (!ready || busy) return;
    setShowPhrase(false);
    setBusy(true);
    setStatus({ type: "info", message: "Encrypting your file on this device…" });
    try {
      const { payload, link, hash } = await seal(file, {
        burn, hours, recipient: mode === "recipient" ? recipient.trim() : "",
        passphrase: mode === "protected" ? phrase : "",
      });
      setStatus({ type: "info", message: "Uploading your encrypted file…" });
      const res = await uploadEncryptedFile(payload, percent => {
        setStatus({ type: "info", message: "Uploading your encrypted file… " + percent + "%" });
      });
      setResult({ url: buildShareUrl(res.share_id, link), hash,
        expires: new Date(res.expires_at).toLocaleString(),
        passphrase: mode === "protected" ? phrase : "" });
      setCode(res.share_id + "." + res.revoke_token);
      setSenderStatus(null);
      setPhrase("");
      setStatus(null);
    } catch (err) {
      setStatus({ type: "error", message: err.name === "DataError" ? "Check the recipient’s public key." : err.message });
    } finally {
      setBusy(false);
    }
  }

  async function copy(value, message, updateStatus) {
    try {
      await copyText(value);
      updateStatus({ type: "success", message });
    } catch {
      updateStatus({ type: "error", message: "Couldn’t copy automatically. Select and copy the text manually." });
    }
  }

  function generatePassphrase() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_~+!=@";
    const random = crypto.getRandomValues(new Uint8Array(18));
    setPhrase(Array.from(random, value => alphabet[value & 63]).join(""));
    setStatus(null);
  }

  async function revoke() {
    const input = code.trim();
    if (!/^[\w-]{32}\.[0-9a-f]{64}$/.test(input)) {
      setSenderStatus({ type: "error", message: "Paste the full sender revocation code." });
      return;
    }
    if (!window.confirm("Revoke this share? People who downloaded the file can still keep their copies.")) return;
    setBusy(true);
    try {
      const [id, token] = input.split(".");
      await revokeShare(id, token);
      setCode(""); setResult(null); setStatus(null);
      setSenderStatus({ type: "success", message: "Share revoked. The link can’t be used to download the file again." });
    } catch (err) {
      setSenderStatus({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="work-card" aria-label={result ? "Your share link" : "Create a share link"}>
        {result ? <div className="result">
          <div className="result-heading">
            <CheckCircleIcon size={29} weight="fill" aria-hidden="true" />
            <div>
              <h2 ref={resultHeading} tabIndex={-1}>Your link is ready</h2>
              <p>Expires {result.expires}</p>
            </div>
          </div>
          <div className="field">
            <label htmlFor="outgoing">Share link</label>
            <div className="share-link">
              <input id="outgoing" className="secret-text" type="text" readOnly value={result.url} onFocus={e => e.target.select()} />
              <button type="button" className="primary" onClick={() => copy(result.url, "Share link copied.", setStatus)}>
                <CopyIcon size={18} aria-hidden="true" /> Copy link
              </button>
            </div>
            <span className="field-hint">
              {mode === "protected" ? "Send the passphrase separately." : mode === "link"
                ? "Anyone with the full link can open your file." : "The recipient will need the identity that matches their public key."}
              {burn && " The share is deleted after the first verified download."}
            </span>
          </div>
          <div className="result-actions">
            {isAndroidApp && <button type="button" className="secondary"
              onClick={() => shareOnAndroid(result.url).catch(() =>
                setStatus({ type: "error", message: "Couldn’t open the share menu. You can copy the link instead." }))}>
              Share link
            </button>}
            <a className="text-button" href={result.url} target="_blank" rel="noopener noreferrer">
              Open link <ArrowSquareOutIcon size={16} aria-hidden="true" />
            </a>
            {result.passphrase && <button type="button" className="secondary"
              onClick={() => copy(result.passphrase, "Passphrase copied. Send it separately.", setStatus)}>
              <CopyIcon size={17} aria-hidden="true" /> Copy passphrase
            </button>}
            <button type="button" className="secondary" disabled={busy} onClick={() => {
              setResult(null); setFile(null); setStatus(null);
            }}>Send another file</button>
          </div>
          <SealBadge fingerprint={result.hash} />
        </div> : <form onSubmit={upload}>
          <fieldset disabled={busy} className="send-form">
            <FileDrop file={file} disabled={busy} onFile={value => { setFile(value); setStatus(null); }} />
            {tooBig && <p className="notice error" role="alert">That file is over {FILE_LIMIT_LABEL}. Remove it and choose a smaller file.</p>}

            <fieldset className="mode-field">
              <legend>Who can open it?</legend>
              <div className="mode-options">
                {modes.map(({ id, label, Icon }) => (
                  <label key={id} className="mode-option">
                    <input type="radio" name="share-mode" value={id} checked={mode === id}
                      onChange={() => { setMode(id); setPhrase(""); setShowPhrase(false); }} />
                    <span><Icon size={18} aria-hidden="true" /> {label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {mode === "recipient" && <div className="field">
              <label htmlFor="recipient">Recipient public key</label>
              <textarea id="recipient" rows={3} maxLength={2048} value={recipient}
                aria-describedby="recipient-hint" onChange={e => setRecipient(e.target.value)} />
              <p id="recipient-hint" className="field-hint">Ask the recipient to share their public key with you directly.</p>
            </div>}
            {mode === "protected" && <div className="field">
              <label htmlFor="secret">Share passphrase</label>
              <PassphraseInput id="secret" autoComplete="new-password" aria-describedby="secret-hint"
                visible={showPhrase} onVisibilityChange={setShowPhrase}
                value={phrase} onChange={e => setPhrase(e.target.value)} />
              <p id="secret-hint" className="field-hint">Generate one or enter at least 14 characters. Send the passphrase separately from the link.</p>
              <div className="actions">
                <button type="button" className="secondary" onClick={generatePassphrase}>Generate passphrase</button>
                {phrase && <button type="button" className="text-button"
                  onClick={() => copy(phrase, "Passphrase copied. Send it separately.", setStatus)}>Copy passphrase</button>}
              </div>
            </div>}

            <details className="share-settings">
              <summary><SlidersHorizontalIcon size={19} aria-hidden="true" /> <span>Sharing options</span>
                <small>{expiryChoices.find(([value]) => value === hours)[1]}{burn && " · one-time download"}</small>
                <CaretDownIcon className="details-caret" size={16} aria-hidden="true" />
              </summary>
              <div className="settings-fields">
                <div className="field">
                  <label htmlFor="expiry">Link expires after</label>
                  <select id="expiry" value={hours} onChange={e => setHours(Number(e.target.value))}>
                    {expiryChoices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
                <label className="checkbox-row">
                  <input type="checkbox" id="burn" checked={burn} onChange={e => setBurn(e.target.checked)} />
                  <span>Delete the share after the first verified download
                    <small>Recipients can keep a copy they already downloaded.</small>
                  </span>
                </label>
              </div>
            </details>

            {isAndroidApp && !acceptedTerms && <label className="checkbox-row">
              <input type="checkbox" onChange={() => {
                setAndroidPreference(TERMS_PREFERENCE, true);
                setAcceptedTerms(true);
              }} />
              <span>I agree to the <a href="https://linkloom-share.pages.dev/terms.html" target="_blank"
                rel="noopener noreferrer">Terms of Use</a>.</span>
            </label>}
            <button className="primary action-button" type="submit" disabled={!ready || busy}>
              {busy ? "Creating link…" : "Create share link"} <ArrowRightIcon size={19} aria-hidden="true" />
            </button>
          </fieldset>
        </form>}
        {status && <p role="status" className={"notice " + status.type}>{status.message}</p>}
      </section>

      <div className="tools">
        <details className="utility" open={result || senderStatus ? true : undefined}>
          <summary>Revoke a share <CaretDownIcon className="details-caret" size={16} aria-hidden="true" /></summary>
          <div className="utility-body">
            <div className="field">
              <label htmlFor="code">Sender revocation code</label>
              <input id="code" className="secret-text" type="text" autoComplete="off" spellCheck={false} value={code}
                aria-describedby="code-hint" disabled={busy} readOnly={Boolean(result)}
                onChange={e => setCode(e.target.value)} onFocus={e => e.target.select()} />
              <p id="code-hint" className="field-hint">Keep this code private. Save it separately if you want to revoke the link later.</p>
            </div>
            <div className="actions">
              {code && <button type="button" className="secondary" onClick={() => copy(code, "Sender code copied.", setSenderStatus)}>
                <CopyIcon size={17} aria-hidden="true" /> Copy code
              </button>}
              <button type="button" className="text-button danger" disabled={busy || !code.trim()} onClick={revoke}>Revoke share</button>
            </div>
            {senderStatus && <p role="status" className={"notice " + senderStatus.type}>{senderStatus.message}</p>}
          </div>
        </details>
        <Identity openRequest={identityRequest} />
      </div>
    </>
  );
}
