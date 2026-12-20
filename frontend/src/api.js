const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");

async function request(path, { method = "GET", token, payload } = {}) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (payload) headers["Content-Type"] = "application/json";
  const response = await fetch(API_BASE + "/api/" + path, {
    method, headers, body: JSON.stringify(payload), credentials: "omit",
    referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(typeof error.detail === "string" ? error.detail : "Request failed (" + response.status + ")");
  }
  if (response.status !== 204) return response.json();
}

export const uploadEncryptedFile = (payload) => request("upload", { method: "POST", payload });
export const fetchEncryptedFile = ({ shareId, token }) => request("file/" + shareId, { token });
export const confirmDownload = (id, proof) => request("file/" + id + "/confirm", { method: "POST", token: proof });
export const revokeShare = (id, token) => request("file/" + id, { method: "DELETE", token });
