import { useEffect, useState } from "react";
import SendPage from "./pages/SendPage";
import ReceivePage from "./pages/ReceivePage";

const PIPELINE = [
  {
    index: "1",
    algo: "AES-256-GCM",
    desc: "encrypts the file locally before it ever leaves the browser.",
  },
  {
    index: "2",
    algo: "RSA-OAEP",
    desc: "wraps a fresh AES key for every file.",
  },
  {
    index: "3",
    algo: "SHA-256",
    desc: "fingerprints the file so tampering in transit gets caught.",
  },
  {
    index: "4",
    algo: "TRANSFER",
    desc: "keeps filenames and fingerprints inside the encrypted file.",
  },
];

const initialLink = window.location.hash.startsWith("#cv2=") || new URLSearchParams(window.location.search).has("share")
  ? window.location.href : "";
if (initialLink) window.history.replaceState(null, "", window.location.pathname);

export default function App() {

  const [tab, setTab] = useState(initialLink ? "receive" : "send");
  const [incoming, setIncoming] = useState({ link: initialLink, index: 0 });

  useEffect(() => {
    function onLink() {
      if (!window.location.hash.startsWith("#cv2=")) return;
      const link = window.location.href;
      window.history.replaceState(null, "", window.location.pathname);
      setIncoming(previous => ({ link, index: previous.index + 1 }));
      setTab("receive");
    }
    window.addEventListener("hashchange", onLink);
    return () => window.removeEventListener("hashchange", onLink);
  }, []);

  return (
    <div className="app-shell">
      <div className="crt-overlay" aria-hidden="true" />

      <header className="topbar">
        <div className="wordmark">
          <span className="mark">$</span> cryptovault
        </div>
        <nav className="nav-tabs">
          <button className={`nav-tab${tab === "send" ? " active" : ""}`} onClick={() => setTab("send")}>
            SEND
          </button>
          <button className={`nav-tab${tab === "receive" ? " active" : ""}`} onClick={() => setTab("receive")}>
            RECEIVE
          </button>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-eyebrow">./cryptovault --help</div>
          <h1>
            Sealed client-side.
            <br />
            Shared on your terms.
            <span className="cursor" aria-hidden="true" />
          </h1>
          <p>
            cryptovault never receives a plaintext file or a private key. every seal is cut in your
            browser using three algorithms, each doing exactly one job.
          </p>

          <div className="pipeline">
            <div className="pipeline-titlebar">+--- pipeline.log ---+</div>
            <div className="pipeline-rows">
              {PIPELINE.map((step) => (
                <div className="pipeline-step" key={step.index}>
                  <div className="step-index">{step.index}</div>
                  <div className="step-algo">{step.algo}</div>
                  <div className="step-desc">{step.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <div hidden={tab !== "send"}><SendPage /></div>
        {tab === "receive" && <ReceivePage key={incoming.index} initialLink={incoming.link} />}
      </main>

      <footer>
        <span>cryptovault -- cryptography &amp; network security project</span>
        <span>AES-256-GCM // RSA-OAEP // SHA-256</span>
      </footer>
    </div>
  );
}
