const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");
const PART_SIZE = 8 * 1024 * 1024;

async function request(path, { method = "GET", token, payload, bytes, binary = false } = {}) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (payload) headers["Content-Type"] = "application/json";
  if (bytes) headers["Content-Type"] = "application/octet-stream";
  const response = await fetch(API_BASE + "/api/" + path, {
    method, headers, body: bytes ?? JSON.stringify(payload), credentials: "omit",
    referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(typeof error.detail === "string" ? error.detail : "Request failed (" + response.status + ")");
  }
  if (response.status !== 204) return binary ? response.arrayBuffer() : response.json();
}

export async function uploadEncryptedFile({ ciphertext, ...metadata }, onProgress) {
  if (typeof ciphertext === "string") {
    return request("upload", { method: "POST", payload: { ciphertext, ...metadata } });
  }
  const size = ciphertext.byteLength;
  const share = await request("upload/large", { method: "POST", payload: { ...metadata, size } });
  try {
    for (let offset = 0; offset < size; offset += PART_SIZE) {
      const bytes = new Uint8Array(ciphertext, offset, Math.min(PART_SIZE, size - offset));
      await request("file/" + share.share_id + "/content?offset=" + offset, {
        method: "PUT", token: share.revoke_token, bytes,
      });
      onProgress?.(Math.min(100, Math.round((offset + bytes.byteLength) / size * 100)));
    }
    return share;
  } catch (error) {
    await revokeShare(share.share_id, share.revoke_token).catch(() => {});
    throw error;
  }
}

export async function fetchEncryptedFile({ shareId, token }) {
  const path = "file/" + shareId;
  const record = await request(path, { token });
  if (record.binary) record.ciphertext = await request(path + "/content", { token, binary: true });
  return record;
}
export const confirmDownload = (id, proof) => request("file/" + id + "/confirm", { method: "POST", token: proof });
export const revokeShare = (id, token) => request("file/" + id, { method: "DELETE", token });
