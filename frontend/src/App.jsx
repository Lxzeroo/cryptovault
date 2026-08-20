import { useState } from "react";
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
    desc: "wraps the one-time AES key with the receiver's public key.",
  },
  {
    index: "3",
    algo: "SHA-256",
    desc: "fingerprints the file so tampering in transit gets caught.",
  },
  {
    index: "4",
    algo: "TRANSFER",
    desc: "only ciphertext, wrapped key, and hash reach the server.",
  },
];

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const [tab, setTab] = useState(params.get("share") ? "receive" : "send");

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
            Opened by no one else.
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

        {tab === "send" ? <SendPage /> : <ReceivePage />}
      </main>

      <footer>
        <span>cryptovault -- cryptography &amp; network security project</span>
        <span>AES-256-GCM // RSA-OAEP // SHA-256</span>
      </footer>
    </div>
  );
}
