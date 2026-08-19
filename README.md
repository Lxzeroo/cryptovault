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

Open the app, go to **Send**, drop a file (it defaults to your own public key so you can self-test the full round trip), click **Seal & upload**, then copy the share link into **Receive** to decrypt and download it back.

## Deployment (free tier)

- **Backend → Render:** New Web Service → connect this repo → root directory `backend` → build command `pip install -r requirements.txt` → start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`. Free instances spin down after 15 minutes of inactivity and take 30-60s to cold-start on the next request — expected on the free tier, not a bug.
- **Frontend → Vercel:** Import this repo → root directory `frontend` → framework preset Vite → add env var `VITE_API_URL` pointing at your Render backend URL.
- **Database:** SQLite on Render's free tier is fine for a demo, but the filesystem isn't persistent across redeploys. For anything longer-lived, swap `database.py`'s `DATABASE_URL` for a free Supabase Postgres instance.

## Security notes (for the report)

- **AES-GCM over AES-CBC:** GCM is authenticated encryption — it detects ciphertext tampering on decrypt automatically, instead of requiring a separate MAC.
- **A fresh AES key per file:** no key reuse, so compromising one file's key doesn't expose any other file.
- **RSA-OAEP over textbook RSA:** OAEP padding prevents the chosen-ciphertext attacks that plain RSA is vulnerable to.
- **Zero-knowledge server:** because encryption happens client-side, the backend, its database, and anyone who compromises either only ever sees ciphertext.
- **Known limitation:** the RSA private key lives in browser `localStorage`, which is simple but not hardware-backed. A production system would use non-extractable `CryptoKey`s or a proper keystore.

## License

MIT — built as a student project; feel free to fork and extend.
