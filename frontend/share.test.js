import test from "node:test";
import assert from "node:assert/strict";
import { buildShareUrl, parseShareUrl, seal, unseal, MAX_FILE } from "./src/crypto/share.js";
import { generateRsaKeyPair, exportPrivateKey, exportPublicKey, wrapAesKey } from "./src/crypto/rsa.js";
import { generateAesKey, encryptFile, exportAesKeyRaw } from "./src/crypto/aes.js";
import { sha256Hex } from "./src/crypto/hash.js";
import { clearKeyPair, exportBackup, identityInfo, localPrivateKey, saveIdentity } from "./src/crypto/keyStore.js";

globalThis.window = { location: new URL("https://vault.example/") };
const store = new Map();
Object.defineProperty(globalThis, "localStorage", { value: {
  setItem: (k, v) => store.set(k, v), getItem: k => store.get(k), removeItem: k => store.delete(k),
} });
const phrase = "disposable test passphrase";
const file = new File(["some private contents"], "文書.txt");
const id = "z".repeat(32);
const record = ({ ciphertext, iv, wrapped_key, burn_hash }) =>
  ({ ciphertext, iv, wrapped_key, burn: !!burn_hash, version: 2 });
const read = link => parseShareUrl(buildShareUrl(id, link));

test("portable links keep metadata and secrets out of uploads", async () => {
  const { payload, link, hash } = await seal(file, { burn: true, hours: 1 });
  const json = JSON.stringify(payload);
  for (const secret of [hash, file.name, link.key, link.token]) assert.ok(!json.includes(secret));
  assert.equal(new URL(buildShareUrl(id, link)).search, "");
  const result = await unseal(record(payload), read(link));
  assert.equal(result.name, file.name);
  assert.equal(result.hash, hash);
  assert.equal(new TextDecoder().decode(result.bytes), await file.text());
  assert.equal(await sha256Hex(new TextEncoder().encode(result.proof)), payload.burn_hash);
  await assert.rejects(unseal({ ...record(payload), burn: false }, read(link)));
  await assert.rejects(unseal({ ...record(payload), ciphertext: "AAAA" }, read(link)));
  await assert.rejects(unseal({ ...record(payload), iv: "AAAAAAAAAAAAAAAA" }, read(link)));
});

test("protected links require a passphrase and support empty files", async () => {
  const { payload, link } = await seal(new File([], "empty"), { passphrase: phrase, hours: 24 });
  assert.ok(!link.key);
  assert.ok(!JSON.stringify([payload, link]).includes(phrase));
  await assert.rejects(unseal(record(payload), read(link), "wrong"));
  assert.equal((await unseal(record(payload), read(link), phrase)).bytes.byteLength, 0);
  await assert.rejects(seal(file, { passphrase: "short" }));
});

test("legacy identity migration and encrypted backup round trip", async () => {
  const old = await generateRsaKeyPair();
  const pub = await exportPublicKey(old.publicKey);
  const priv = await exportPrivateKey(old.privateKey);
  localStorage.setItem("cryptovault_public_key", pub);
  localStorage.setItem("cryptovault_private_key", priv);
  await saveIdentity(phrase);
  assert.ok(!store.has("cryptovault_private_key"));
  const backup = exportBackup();
  assert.ok(!atob(backup).includes(priv));
  const { payload, link } = await seal(file, { recipient: pub, hours: 6 });
  assert.ok(!link.box && !link.key);
  clearKeyPair();
  await assert.rejects(saveIdentity("not the correct phrase", backup));
  await saveIdentity(phrase, backup);
  assert.equal(identityInfo().pub, pub);
  const result = await unseal(record(payload), read(link), phrase, localPrivateKey);
  assert.equal(result.name, file.name);
  const wrong = await generateRsaKeyPair();
  await assert.rejects(unseal(record(payload), read(link), phrase, () => wrong.privateKey));
  await assert.rejects(saveIdentity(phrase, btoa(JSON.stringify({ pub, priv: await exportPrivateKey(wrong.privateKey) }))));
  assert.equal(identityInfo().pub, pub);
});

test("original v1 portable links remain readable", async () => {
  const pair = await generateRsaKeyPair();
  const key = await generateAesKey();
  const { ciphertext, iv } = await encryptFile(file, key);
  const wrapped_key = await wrapAesKey(await exportAesKeyRaw(key), pair.publicKey);
  const toUrl = b64 => b64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const pkg = { v: 1, key: toUrl(await exportPrivateKey(pair.privateKey)) };
  const link = parseShareUrl("https://vault.example/?share=1234567890123456#" + toUrl(btoa(JSON.stringify(pkg))));
  const sha256_hash = await sha256Hex(await file.arrayBuffer());
  const legacy = { version: 1, filename: file.name, sha256_hash, ciphertext, iv, wrapped_key };
  assert.equal((await unseal(legacy, link)).name, file.name);
});

test("malformed links and oversized files are rejected", async () => {
  assert.throws(() => parseShareUrl(id));
  assert.throws(() => parseShareUrl("#cv2=bad"));
  await assert.rejects(seal({ size: MAX_FILE + 1 }, {}));
});
