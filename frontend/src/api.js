const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

async function handle(res) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${res.status})`);
  }
  return res.json();
}

export async function uploadEncryptedFile(payload) {
  const res = await fetch(`${API_BASE}/api/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handle(res);
}

export async function fetchEncryptedFile(shareId) {
  const res = await fetch(`${API_BASE}/api/file/${encodeURIComponent(shareId)}`);
  return handle(res);
}

/**
 * Tell the server a download succeeded, so burn-after-download can consume
 * the share. Only call this AFTER local AES-GCM decryption and SHA-256
 * verification both succeed -- never before, so a failed unwrap/decrypt
 * doesn't permanently burn the file (see ReceivePage).
 */
export async function confirmDownload(shareId) {
  const res = await fetch(`${API_BASE}/api/file/${encodeURIComponent(shareId)}/confirm`, {
    method: "POST",
  });
  return handle(res);
}

export async function verifyHash(shareId, sha256_hash) {
  const res = await fetch(`${API_BASE}/api/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ share_id: shareId, sha256_hash }),
  });
  return handle(res);
}
