import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, DownloadSimpleIcon, LinkSimpleIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { FILE_LIMIT_LABEL } from "../crypto/share";
import Wordmark from "./Wordmark";

const GUIDE_KEY = "cryptovault_quick_guide_v1";
const steps = [
  {
    title: "Send your first file",
    description: "Open Send and choose or drop in a file up to " + FILE_LIMIT_LABEL + ". Choose who can open it, then select Create share link.",
    tip: "There’s no account to create. Use Sharing options to change when the link expires.",
    icon: UploadSimpleIcon,
  },
  {
    title: "Share the complete link",
    description: "Copy the link and send it to your recipient. If you chose a passphrase, send that separately.",
    tip: "Keep the sender revocation code private. You’ll need it if you want to turn off the link later.",
    icon: LinkSimpleIcon,
  },
  {
    title: "Open a file someone sent you",
    description: "Open the link directly or paste it into Receive. Enter the passphrase if asked, then select Decrypt and download.",
    tip: "Only open files you were expecting from someone you trust.",
    icon: DownloadSimpleIcon,
  },
];

export function hasSeenGuide() {
  try { return localStorage.getItem(GUIDE_KEY) === "seen"; }
  catch { return false; }
}

export function rememberGuide() {
  try { localStorage.setItem(GUIDE_KEY, "seen"); }
  catch { /* The guide still closes when browser storage is unavailable. */ }
}

export default function QuickGuide({ onDismiss }) {
  const [index, setIndex] = useState(0);
  const dialogRef = useRef(null);
  const headingRef = useRef(null);
  const { title, description, tip, icon: StepIcon } = steps[index];
  const last = index === steps.length - 1;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useLayoutEffect(() => headingRef.current.focus(), [index]);

  return (
    <dialog ref={dialogRef} className="guide-dialog" aria-labelledby="guide-title" aria-describedby="guide-description"
      onCancel={event => { event.preventDefault(); onDismiss(); }}>
      <header className="guide-header">
        <div className="guide-brand">
          <Wordmark />
          <p className="guide-step">Quick guide · Step {index + 1} of {steps.length}</p>
        </div>
        <button type="button" className="text-button" onClick={onDismiss}>Skip tutorial</button>
      </header>
      <div className="guide-content">
        <div className="guide-icon"><StepIcon size={28} aria-hidden="true" /></div>
        <h2 id="guide-title" ref={headingRef} tabIndex={-1}>{title}</h2>
        <p id="guide-description">{description}</p>
        <p className="guide-tip">{tip}</p>
      </div>
      <footer className="guide-footer">
        {index > 0 && <button className="secondary" type="button" onClick={() => setIndex(previous => previous - 1)}>
          <ArrowLeftIcon size={17} aria-hidden="true" /> Back
        </button>}
        <button className="primary" type="button" onClick={last ? onDismiss : () => setIndex(previous => previous + 1)}>
          {last ? "Done" : "Next"} <ArrowRightIcon size={17} aria-hidden="true" />
        </button>
      </footer>
    </dialog>
  );
}
