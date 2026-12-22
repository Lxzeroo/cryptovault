import { useEffect, useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, BookOpenIcon } from "@phosphor-icons/react";
import SendPage from "./pages/SendPage";
import ReceivePage from "./pages/ReceivePage";
import QuickGuide, { hasSeenGuide, rememberGuide } from "./components/QuickGuide";
import Wordmark from "./components/Wordmark";
import { isAndroidApp, listenForAndroidLinks, openInBrowser } from "./android";

const initialLink = window.location.hash.startsWith("#cv2=") || new URLSearchParams(window.location.search).has("share")
  ? window.location.href : "";
if (initialLink) window.history.replaceState(null, "", window.location.pathname);

export default function App() {
  const [tab, setTab] = useState(initialLink ? "receive" : "send");
  const [incoming, setIncoming] = useState({ link: initialLink, index: 0 });
  const [guideOpen, setGuideOpen] = useState(() => !initialLink && !hasSeenGuide());
  const guideButton = useRef(null);
  const [identityRequest, setIdentityRequest] = useState(0);
  const receiving = tab === "receive";

  useEffect(() => {
    function receiveLink(link) {
      setIncoming(previous => ({ link, index: previous.index + 1 }));
      setTab("receive");
      setGuideOpen(false);
    }
    function onLink() {
      if (!window.location.hash.startsWith("#cv2=")) return;
      const link = window.location.href;
      window.history.replaceState(null, "", window.location.pathname);
      receiveLink(link);
    }
    const stopAndroid = listenForAndroidLinks(receiveLink);
    window.addEventListener("hashchange", onLink);
    return () => {
      stopAndroid?.();
      window.removeEventListener("hashchange", onLink);
    };
  }, []);

  function finishGuide() {
    rememberGuide();
    setGuideOpen(false);
    requestAnimationFrame(() => guideButton.current?.focus());
  }

  function goHome(event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setTab("send");
    window.scrollTo(0, 0);
  }

  return (
    <div className="app-shell" onClick={isAndroidApp ? event => {
      const link = event.target.closest('a[target="_blank"]');
      if (!link) return;
      event.preventDefault();
      openInBrowser(link.href).catch(() => {});
    } : undefined}>
      <a className="skip-content" href="#workspace">Skip to file sharing</a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="home-link" href="/" aria-label="Linkloom home" onClick={goHome}>
            <Wordmark />
          </a>
          <nav className="nav-tabs" aria-label="File sharing">
            <button type="button" aria-current={!receiving ? "page" : undefined} onClick={() => setTab("send")}>
              <ArrowUpIcon size={17} aria-hidden="true" /> Send
            </button>
            <button type="button" aria-current={receiving ? "page" : undefined} onClick={() => setTab("receive")}>
              <ArrowDownIcon size={17} aria-hidden="true" /> Receive
            </button>
          </nav>
          <button type="button" ref={guideButton} className="guide-trigger" onClick={() => setGuideOpen(true)}>
            <BookOpenIcon size={19} aria-hidden="true" /> <span>Quick guide</span>
          </button>
        </div>
      </header>

      <main id="workspace" tabIndex={-1} className="workspace">
        <div className="work-column">
          <div className="page-intro">
            <h1>{receiving ? "Open a shared file." : "Share a file privately."}</h1>
            <p>{receiving ? "Use the complete Linkloom link from your sender to decrypt and download the file." :
              "Choose a file and who can open it, then share the link."}</p>
          </div>
          <div hidden={receiving}><SendPage identityRequest={identityRequest} /></div>
          <div hidden={!receiving}><ReceivePage key={incoming.index} initialLink={incoming.link} onManageIdentity={() => {
            setTab("send");
            setIdentityRequest(count => count + 1);
          }} /></div>
        </div>

        <aside className="privacy-card" aria-labelledby="privacy-heading">
          <img src="/locked-folders.webp" alt="" width="1200" height="800" fetchPriority="high" />
          <div className="privacy-caption">
            <h2 id="privacy-heading">Encrypted before it leaves your device</h2>
            <dl className="privacy-details">
              <div>
                <dt>On your device</dt>
                <dd>Linkloom encrypts and decrypts files on your device. Readable files and filenames stay there.</dd>
              </div>
              <div>
                <dt>On the server</dt>
                <dd>Linkloom stores an encrypted copy for sharing and never receives the key needed to open it.</dd>
              </div>
            </dl>
          </div>
        </aside>
      </main>

      <footer className="page-footer">
        <div className="footer-brand">
          <Wordmark />
          <a href="https://github.com/Lxzeroo" target="_blank" rel="noopener noreferrer">Lxzeroo/Affan</a>
          <a href="https://linkloom-share.pages.dev/privacy.html" target="_blank" rel="noopener noreferrer">Privacy</a>
        </div>
        <a href="https://github.com/Lxzeroo/cryptovault" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
      </footer>
      {guideOpen && <QuickGuide onDismiss={finishGuide} />}
    </div>
  );
}
