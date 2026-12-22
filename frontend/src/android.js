const bridge = window.LinkloomAndroid;
export const isAndroidApp = Boolean(bridge);

const pending = new Map();
let sequence = 0;

if (bridge) {
  bridge.onmessage = ({ data }) => {
    const { id, error, value, incoming } = JSON.parse(data);
    if (incoming) {
      window.dispatchEvent(new CustomEvent("linkloom:incoming", { detail: incoming }));
      return;
    }
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error));
    else request.resolve(value);
  };
}

function call(action, fields = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    try {
      bridge.postMessage(JSON.stringify({ id, action, ...fields }));
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
}

function incomingLink(text) {
  for (const candidate of text.match(/https:\/\/[^\s<>"]+/gi) || []) {
    try {
      const url = new URL(candidate);
      if ([window.location.origin, "https://cryptovault-navy.vercel.app"].includes(url.origin)
          && !url.username && !url.password && url.pathname === "/"
          && (url.hash.startsWith("#cv2=") || url.searchParams.has("share"))) return url.href;
    } catch { /* Ignore text that is not a URL. */ }
  }
  return "";
}

export function listenForAndroidLinks(onLink) {
  if (!bridge) return;
  function handleIncoming(event) {
    const link = incomingLink(event.detail);
    if (link) onLink(link);
  }
  window.addEventListener("linkloom:incoming", handleIncoming);
  call("ready").catch(() => {});
  return () => window.removeEventListener("linkloom:incoming", handleIncoming);
}

export function copyText(text) {
  return bridge ? call("copy", { text }) : navigator.clipboard.writeText(text);
}

export const shareOnAndroid = text => call("share", { text });
export const openInBrowser = url => call("open", { url });
export const reportAndroidShare = shareId => call("report", { shareId });

export function getAndroidPreference(key) {
  try { return localStorage.getItem(key) === "1"; } catch { return false; }
}

export function setAndroidPreference(key, enabled) {
  try {
    if (enabled) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch { /* Keep the current session usable if storage is unavailable. */ }
}

export async function saveOnAndroid({ bytes, name }) {
  const selected = await call("chooseSave", { name });
  if (!selected) return false;
  try {
    const data = new Uint8Array(bytes.buffer || bytes, bytes.byteOffset || 0, bytes.byteLength);
    const chunkSize = 256 * 1024;
    for (let offset = 0; offset < data.byteLength; offset += chunkSize) {
      const chunk = data.subarray(offset, offset + chunkSize);
      let binary = "";
      for (let index = 0; index < chunk.length; index += 8192) {
        binary += String.fromCharCode(...chunk.subarray(index, index + 8192));
      }
      await call("write", { data: btoa(binary) });
    }
    await call("finishSave");
    return true;
  } catch (error) {
    await call("abortSave").catch(() => {});
    throw error;
  }
}
