# Linkloom

[Open Linkloom](https://linkloom-share.pages.dev/)

[Download Linkloom for Android](https://github.com/Lxzeroo/cryptovault/releases/latest)

Linkloom is a browser-based file sharing project built with React, Web Crypto, FastAPI and SQLite. It demonstrates AES-256-GCM, RSA-OAEP and SHA-256 in a single transfer. The browser encrypts the file, filename and plaintext fingerprint before upload.

The first visit to the homepage opens a three-step tutorial. Select **Skip tutorial** to start immediately, or open **Quick guide** from any screen to revisit it.

## Send a file

Choose a file up to 100 MB and select who can open it. For passphrase sharing, you can generate and copy a random passphrase from Send.

| Mode | What to send | What the recipient needs |
| --- | --- | --- |
| Anyone with the complete link | The full link including everything after `#` | A browser that supports Web Crypto |
| Link + passphrase | The full link and a long, unique passphrase through a different channel | Both secrets |
| Specific recipient | The full link after checking the recipient's public key with them directly | The corresponding private identity and its passphrase |

Choose an expiry from one hour to seven days. The default is 24 hours. After upload, **save the private revocation code separately**. It can delete the share and is displayed only during this session. To use it later open **Send → Revoke a share**, paste the code and confirm revocation. The recipient link does not grant this permission.

**Delete the share after the first verified download** asks the server to remove the file after the browser decrypts and checks it, before the browser starts saving it. Confirmation requires a random proof carried inside the encrypted file. Only one concurrent confirmation can succeed. A failed decryption leaves the share available. A network failure or cancelled save after deletion can mean the file must be sent again. A recipient can retain an earlier download or skip confirmation with their own client. Revocation and expiry cannot recall copies.

## Receive a file

Open the link or paste it into **Receive**. The app clears the incoming link from the address bar. Keep the original message if you need to reload. Enter the passphrase if prompted, then choose **Decrypt and download**. Only open files from trusted sources. File integrity does not authenticate the sender or check the contents for malware.

To receive addressed shares, first open **Send → Recipient identity**, choose a passphrase and create an identity. Give senders only your public key. Copy the encrypted backup somewhere private and keep the passphrase separately. Restore it in another browser using **Import identity**. Clearing site data without a backup can permanently lose access.

## Local setup

Use Python 3.14 and Node.js 22.12+ on the 22.x line or a supported newer Node release. Start two terminals from the project root.

### API

```sh
cd backend
python -m venv venv
# On Windows PowerShell use .\venv\Scripts\Activate.ps1
source venv/bin/activate
python -m pip install -r requirements-test.txt
python -m pytest -q
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Web app

```sh
cd frontend
npm ci
npm test
npm run build
npm run dev
```

Open [localhost:5173](http://localhost:5173). The default API URL is `http://localhost:8000`. Set `VITE_API_URL` in `frontend/.env` before building if needed.

For a browser check, upload a disposable file with a passphrase and deletion enabled. Open the link in a private window. A wrong passphrase should allow retry. A correct one should download identical bytes, and a further attempt should report the share unavailable. Test a second share with deletion disabled, reload the sender page, and revoke it with the saved code.

## Version 2 design

- **File encryption** uses a fresh AES-256 key and a random 96-bit IV for each file. The encrypted body contains a length-prefixed JSON header and the file bytes. The header includes the filename, SHA-256 of the original bytes and an optional deletion proof.
- **Key sharing** uses RSA-OAEP with SHA-256. The browser generates a new 2048-bit pair for each portable link or uses a verified recipient public key. Portable links carry the private key in the [URL fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment). Addressed links omit the key. A digest in the fragment binds the encrypted file to the link.
- **Passphrase protection** encrypts a portable private key or a local identity with AES-256-GCM. Web Crypto derives the key with PBKDF2-HMAC-SHA-256, a random 16-byte salt and 600,000 iterations. Use a strong unique passphrase. Anyone who obtains the protected material can try guesses offline. See [OWASP work factors](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2).
- **Authorization** uses separate random 256-bit credentials for reading, revoking and optional deletion confirmation. The database stores only their SHA-256 digests. The API receives the relevant credential in an Authorization header. Avoid logging authorization headers, bodies, responses or full links.
- **Visible information** includes ciphertext length, wrapped key, IV, random identifier, expiry and deletion policy. Infrastructure can also observe IP addresses and timing. A compromised browser, third-party extension or malicious frontend can see plaintext and secrets. Browser storage is not hardware-backed. This student project has not undergone an independent security audit.

## Deployment and upgrades

Deploy both components together. Back up SQLite first. The backend creates a separate `shares_v2` table. It reads existing 16-character v1 links and preserves their original ID-based retrieval and burn confirmation. Old rows can still contain filenames and hashes. **Resend sensitive files using new links** to gain the new protections. Expired and consumed records are pruned at startup and every five minutes while running. Cleanup does not erase backups or guarantee forensic erasure.

Older browser identities remain usable. Select **Protect existing identity** to replace the original plaintext local key with an encrypted copy. Old exported backups are accepted and encrypted on import. Store the new backup securely. Protecting a key cannot invalidate an old backup.

The v2 upload format rejects legacy uploads and unbounded expiry. Hash verification now happens locally. The old `/api/verify` endpoint has been removed. Refresh cached clients after rollout.

| Component | Configuration |
| --- | --- |
| Backend on Render | Set root to `backend`, build with `pip install -r requirements.txt` and start with `uvicorn app.main:app --host 0.0.0.0 --port $PORT`. Check the [Python runtime selection](https://render.com/docs/python-version). Use HTTPS. |
| CORS | Set `ALLOWED_ORIGINS` to the exact HTTPS frontend origins separated by commas, without trailing slashes. Local defaults allow localhost and 127.0.0.1 on port 5173. |
| Frontend on Cloudflare Pages | Deploy the Vite frontend from `dist`. Set `VITE_API_URL` to the HTTPS Render API origin before building. |
| Storage | Use a persistent SQLite volume. `DATABASE_URL` defaults to `sqlite:///./cryptovault.db`. The capacity check uses SQLite transactions. `MAX_SHARES` defaults to 100 v2 records. MAX_LARGE_STORAGE defaults to 1 GiB of reserved large-share capacity in bytes. Plan for SQLite journals and backups. |

For files over 10 MiB, the browser sends the encrypted bytes in pieces. The share becomes available once every piece arrives. Unfinished uploads expire after 45 minutes and get removed at the next cleanup. Existing links still work. Render free instances lose local SQLite data when restarted or redeployed. [Render storage limitations](https://render.com/docs/free#local-files-lost-on-redeploy).

The API caps request sizes and allows ten upload attempts a minute per client IP per process. Before public use, add shared rate limits, connection limits, trusted proxy settings and storage monitoring at the hosting layer. Anonymous uploads can exhaust a small vault. CORS is a browser policy and does not authenticate API callers. See [OWASP REST security guidance](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).

Dependabot checks npm and Python requirements weekly when enabled on the default branch. Review dependency changes and rerun both test suites before deployment.

### Cloudflare Pages frontend

The Linkloom frontend uses Cloudflare Pages Direct Upload. In the frontend directory, install dependencies with npm ci, build with npm run build, then deploy dist with npx wrangler pages deploy dist --project-name linkloom-share --branch main. The Vercel address remains available for links and recipient identities created there. Set VITE_SITE_URL to the assigned public HTTPS origin and VITE_API_URL to the Render API origin. The build uses the site origin for search metadata, robots.txt, and the sitemap. The Pages headers are in frontend/public/_headers.

Add the exact new Pages origin to the Render API's ALLOWED_ORIGINS list while retaining origins still used by existing shares. Verify an upload and a download before switching public links. Recipient identities are tied to the original browser origin. To move an identity, export its encrypted backup from the old site and import it on the new site.

## Android

Linkloom for Android packages the React interface with Android's file picker, save dialog, clipboard and share sheet. Send a link from the app or choose Linkloom when sharing an existing link as text from another Android app. You can also paste the complete link on the Receive screen. To transfer a recipient identity from the website, import its encrypted backup in the app.

### Build and test

Use Node 22.12+, JDK 17 or newer, Gradle 8.13, Android SDK Platform 36 and Build Tools 35.0.0. The app supports Android 8 and later with an updated Android System WebView.

```sh
cd frontend
npm ci
VITE_API_URL=https://cryptovault-rrmp.onrender.com npm run build -- --mode android
cd ..
gradle -p android lintDebug assembleDebug bundleRelease
```

On PowerShell, set `$env:VITE_API_URL = 'https://cryptovault-rrmp.onrender.com'` before running the build command. The preview APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. The [Android workflow](.github/workflows/android.yml) also offers the preview APK as a build artifact.

Test on Android with an up-to-date WebView. Send a disposable file from the app and open it on the website, then send a passphrase-protected file from the website and share the link into the app using the Android share sheet. Confirm the app accepts the correct passphrase, saves through the system picker and produces identical bytes. Check a cancelled save and retry, a recipient identity import, an expired link, revocation and the one-time download option. Test a binary upload above 10 MiB and check file picker and keyboard behavior on a small screen.

### GitHub Releases and Google Play

The release package ID is `io.github.lxzeroo.linkloom`. Keep the same app signing key for the GitHub APK and Play-distributed APKs so Android can update a compatible install across channels. Supply your app signing key when setting up [Play App Signing](https://developer.android.com/studio/publish/app-signing#app-signing-google-play), and use a separate upload key for the Play bundle. Store both keys and their passwords securely.

Set the GitHub Actions repository secrets `ANDROID_APP_KEYSTORE_BASE64`, `ANDROID_APP_STORE_PASSWORD`, `ANDROID_APP_KEY_ALIAS` and `ANDROID_APP_KEY_PASSWORD`. Add the matching four `ANDROID_UPLOAD_*` secrets for the Play upload key. Update both version fields in `android/app/build.gradle` for subsequent releases. Run the **Android** workflow on `main` with its release option enabled. It creates a draft GitHub release with the signed APK and checksum, and a separate signed AAB artifact for Play Console. Publish the GitHub release after testing the signed build.

Open a [Play Console account](https://support.google.com/googleplay/android-developer/answer/6112435), configure Play App Signing, prepare screenshots and store text, and complete the content rating and [Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469). Deploy and link the [privacy policy](https://linkloom-share.pages.dev/privacy.html). For eligible new personal accounts, run a [closed test](https://support.google.com/googleplay/android-developer/answer/14151465) with 12 testers opted in continuously for 14 days before requesting production access.

Review Google Play’s [user-generated content policy](https://support.google.com/googleplay/android-developer/answer/9876937) for private file sharing, including applicable reporting and moderation requirements. For off-Play installs in regions where [Android developer verification](https://developer.android.com/developer-verification) applies, register the package and signing certificate in Play Console.

## License

MIT. See [LICENSE](LICENSE).
