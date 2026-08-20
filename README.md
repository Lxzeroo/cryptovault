# CryptoVault

End-to-end encrypted file sharing. The server only ever stores ciphertext, a
wrapped key, and a hash — never a plaintext file or a private key.

Built for a Cryptography and Network Security project-based assignment,
implementing three cryptographic algorithms that each solve a different
security goal in one working pipeline.

## Why three algorithms, one app

| Algorithm | Role | Security goal |
|---|---|---|
| **AES-256-GCM** | Encrypts the file itself, client-side, before upload | Confidentiality + integrity of the ciphertext (authenticated encryption) |
| **RSA-OAEP (2048-bit)** | Wraps the one-time AES key with the receiver's public key | Key exchange — only the receiver's private key can unwrap it |
| **SHA-256** | Hashes the original file | Integrity — proves the decrypted file matches what was sent |

All three run in the browser via the [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API). The FastAPI backend is intentionally "blind" — it stores and serves encrypted blobs but never touches a plaintext file or a private key.

## How it works

**Sending a file:**
1. A random AES-256 key is generated for this file only.
2. The file is encrypted with AES-256-GCM (produces ciphertext + a 12-byte IV).
3. The original file's bytes are hashed with SHA-256, before encryption.
4. The AES key is wrapped (encrypted) with the receiver's RSA-OAEP public key.
5. Ciphertext, IV, wrapped key, and hash are uploaded. The plaintext and the AES key never leave the browser in usable form.

**Receiving a file:**
1. The ciphertext bundle is fetched by share id.
2. The wrapped AES key is unwrapped with the receiver's RSA private key (kept in `localStorage`, never uploaded).
3. AES-256-GCM decrypts the ciphertext — this step also verifies the GCM authentication tag, so tampering is caught automatically.
4. The decrypted bytes are hashed again with SHA-256 and compared to the original hash to confirm end-to-end integrity.
5. The file downloads.

## Stack

- **Frontend:** React + Vite, Web Crypto API for all cryptography, no crypto libraries — everything uses the browser's native `crypto.subtle`.
- **Backend:** FastAPI + SQLAlchemy + SQLite, three routes (`/api/upload`, `/api/file/{id}`, `/api/verify`) plus health/delete.
- **Hosting (free tier):** Vercel (frontend) + Render (backend). See [Deployment](#deployment) below.

## Project structure

```
cryptovault/
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI routes
│   │   ├── database.py      # SQLAlchemy models + SQLite setup
│   │   └── schemas.py       # Pydantic request/response models
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── crypto/
│   │   │   ├── aes.js       # AES-256-GCM encrypt/decrypt
│   │   │   ├── rsa.js       # RSA-OAEP keypair + wrap/unwrap
│   │   │   ├── hash.js      # SHA-256
│   │   │   ├── keyStore.js  # Persists the local RSA keypair
│   │   │   └── encoding.js  # base64/hex helpers
│   │   ├── pages/
│   │   │   ├── SendPage.jsx
│   │   │   └── ReceivePage.jsx
│   │   ├── components/
│   │   │   ├── FileDrop.jsx
│   │   │   └── SealBadge.jsx
│   │   ├── api.js
│   │   └── App.jsx
│   └── package.json
└── README.md
```

## Running locally

**Backend:**
```bash
cd backend
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
# runs on http://localhost:8000
```

**Frontend:**
```bash
cd frontend
npm install
cp .env.example .env   # VITE_API_URL=http://localhost:8000
npm run dev
# runs on http://localhost:5173
```

Open the app, go to **Send**, drop a file, leave the share mode on "Anyone with link" (the default), click **Seal & upload**, then paste the *complete* share link (including everything after `#`) into **Receive** — works from the same browser, a different browser, incognito, or another device.

## Deployment (free tier)

- **Backend → Render:** New Web Service → connect this repo → root directory `backend` → build command `pip install -r requirements.txt` → start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`. `backend/runtime.txt` pins Python 3.12 (Render's default has drifted to versions where the pinned `pydantic-core` wheel isn't available — don't remove this file without upgrading dependencies first). Free instances spin down after 15 minutes of inactivity and take 30-60s to cold-start on the next request — expected on the free tier, not a bug.
  - Set the `ALLOWED_ORIGINS` environment variable to your deployed Vercel URL(s), comma-separated, e.g. `ALLOWED_ORIGINS=https://cryptovault.vercel.app,http://localhost:5173`. The backend rejects cross-origin requests from anything not in this list — it no longer defaults to `allow_origins=["*"]`.
- **Frontend → Vercel:** Import this repo → root directory `frontend` → framework preset Vite → add env var `VITE_API_URL` pointing at your Render backend URL, enabled for Production (and Preview if used). Redeploy after setting it — Vite bakes env vars in at build time.
- **Database:** SQLite on Render's free tier is fine for a demo, but the filesystem isn't persistent across redeploys/restarts. For anything longer-lived, swap `database.py`'s `DATABASE_URL` for a free Supabase Postgres instance — the schema is small enough to port directly.

## Cross-browser / cross-device architecture

**Root cause of the original bug:** each browser generated and stored its own RSA-OAEP identity keypair in `localStorage`. The Send flow defaulted to wrapping the AES key with *your own* public key (a same-browser self-test default) — so the wrapped key could only ever be unwrapped by the private key sitting in that same browser's `localStorage`. Opening the link anywhere else meant the receiving browser had a completely different RSA keypair, so RSA-OAEP unwrap silently produced garbage, and the failure surfaced as an undifferentiated `INTEGRITY_FAIL` regardless of what actually went wrong.

**The fix:** by default, Send now generates a **fresh, single-use RSA-OAEP keypair for that one file** at seal time. Its public half wraps the AES key (as before); its private half is exported and packed into the **URL fragment** of the share link (`#...`, versioned base64url-encoded JSON) — never sent to the backend, never stored server-side, never dependent on any browser's local state. Any browser that opens the *complete* link can import that key locally and decrypt. The old per-browser identity keypair still exists, now scoped to an optional **"specific recipient"** addressed-sharing mode (Send page → share-mode toggle), with export/import so an identity can deliberately be carried to another browser for that use case.

**What the server sees:** ciphertext, IV, RSA-OAEP-wrapped AES key, SHA-256 hash, filename, expiry, burn-after-download flag/state, and the opaque share id. Nothing else — never a plaintext file, a raw AES key, or an RSA private key.

**What stays client-side only:** the plaintext file, the raw AES key, and every RSA private key (both the per-file ephemeral one in the fragment and the optional persistent identity one in `localStorage`).

**Burn-after-download safety:** the server no longer marks a file "consumed" on `GET` — that happens through a separate `POST /api/file/{id}/confirm`, which the frontend calls only after RSA unwrap, AES-GCM decrypt, *and* SHA-256 verification all succeed. A failed decrypt attempt never burns the share.

## Files changed for the cross-browser fix

| File | Change |
|---|---|
| `frontend/src/crypto/share.js` | New. base64url helpers plus `createSharePackage` / `encodeSharePackage` / `decodeSharePackage` / `buildShareUrl` / `parseShareUrl`. |
| `frontend/src/crypto/keyStore.js` | Added `exportIdentityPrivateKey` / `importIdentityPrivateKey` (bundles both key halves) for the optional addressed-sharing identity. |
| `frontend/src/pages/SendPage.jsx` | Rewritten: per-file ephemeral RSA keypair by default ("anyone with link"); optional "specific recipient" mode preserves the old addressed flow; share link now carries the fragment; added identity export/import/clear controls and a security warning under the link. |
| `frontend/src/pages/ReceivePage.jsx` | Rewritten: parses full links or bare ids via `parseShareUrl`; imports the ephemeral key from the fragment (falls back to local identity for legacy links); staged `[1/5]…[5/5]` status messages; specific error classification instead of a blanket `INTEGRITY_FAIL`; calls `confirmDownload` only after verified success. |
| `frontend/src/api.js` | Added `confirmDownload(shareId)`. |
| `backend/app/main.py` | `GET /api/file/{id}` no longer marks burn-after-download as consumed; added `POST /api/file/{id}/confirm` for that; CORS now reads `ALLOWED_ORIGINS` from env instead of `"*"`. |
| `backend/app/database.py` | Added `crypto_version` column (default `"1"`) for future format changes — no secret material added. |
| `backend/runtime.txt` | New. Pins Python 3.12 for Render. |

## Cross-browser test procedure

1. **Same browser:** seal a file, open the share link in the same tab, unseal — succeeds (baseline).
2. **Different browser:** seal in Browser A, paste the complete link into Browser B — succeeds with no shared state between them.
3. **Incognito:** seal in a normal window, open the link in an incognito/private window — succeeds.
4. **Different device:** seal on one machine, open the complete link on a phone or another computer — succeeds.
5. **Burn-after-download:** check the box before sealing; first unseal succeeds; a second attempt on the same link cleanly returns `FILE ALREADY CONSUMED`.
6. **Legacy/incomplete link:** paste only the bare share id (no `#...`) into Receive — shows `SHARE PACKAGE MISSING` with guidance, not a generic integrity error.

All six were verified against a local run of this codebase (isolated browser contexts standing in for genuinely separate browsers) before shipping this change.

## Security notes (for the report)

- **AES-GCM over AES-CBC:** GCM is authenticated encryption — it detects ciphertext tampering on decrypt automatically, instead of requiring a separate MAC.
- **A fresh AES key per file:** no key reuse, so compromising one file's key doesn't expose any other file.
- **RSA-OAEP over textbook RSA:** OAEP padding prevents the chosen-ciphertext attacks that plain RSA is vulnerable to.
- **A fresh RSA keypair per file (default mode):** the ephemeral keypair used to wrap each file's AES key is single-use and travels only in the URL fragment, so compromising one share link's key material doesn't expose any other file, and it's never persisted anywhere.
- **Zero-knowledge server:** because encryption happens client-side, the backend, its database, and anyone who compromises either only ever sees ciphertext.
- **URL fragments and the network:** the browser never includes the `#...` fragment in HTTP requests, so it never reaches the backend, proxies, or server logs — only query params and paths do. The complete share link is nonetheless a bearer secret and should be treated like one.
- **Known limitation:** the optional persistent identity's RSA private key lives in browser `localStorage`, which is simple but not hardware-backed. A production system would use non-extractable `CryptoKey`s or a proper keystore.

## License

MIT — built as a student project; feel free to fork and extend.
