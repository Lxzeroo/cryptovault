// Signature element: a terminal status pane instead of an icon or badge --
// per the design system, stats are shown as raw progress bars, not icons.
// While AES-GCM runs, a scrolling bar block simulates a live process; once
// done it settles into a static [OK]/[FAIL] line with the SHA-256 fingerprint.
const LABELS = {
  idle: "STANDBY",
  sealing: "ENCRYPTING...",
  sealed: "SEALED",
  verified: "VERIFIED",
  broken: "INTEGRITY_FAIL",
};

export default function SealBadge({ state = "idle", fingerprint = "" }) {
  const isSealing = state === "sealing";
  const label = LABELS[state] || LABELS.idle;

  return (
    <div className="seal-wrap">
      <div className="seal-box">
        <div className="seal-box-header">
          <span>seal.status</span>
          <span className={`seal-status-tag ${state}`}>{label}</span>
        </div>
        <div className={`progress-bar${isSealing ? " pulse" : ""}`}>
          {isSealing
            ? "[||||||||||||......................]"
            : state === "broken"
            ? "[xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx]"
            : state === "idle"
            ? "[....................................]"
            : "[||||||||||||||||||||||||||||||||||||]"}
        </div>
        {fingerprint && (
          <div className="seal-caption">
            <span className="fp">{fingerprint.slice(0, 20)}…{fingerprint.slice(-10)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
