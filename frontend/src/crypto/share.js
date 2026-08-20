// Share package: the client-side secret material that lets ANY browser --
// not just the one that sealed the file -- decrypt it. It travels in the
// URL fragment (after '#'), which browsers never send to a server, so the
// backend never sees it (see api.js / fetchEncryptedFile, which is only
// ever called with the share id).
//
// v1 package shape: { v: 1, key: "<base64url PKCS8 RSA private key>" }
// This is the per-file EPHEMERAL RSA private key (see rsa.js) generated at
// seal time -- not the sender's or receiver's persistent browser identity.
// That's what makes the link portable: unwrapping the AES key no longer
// depends on a keypair that happens to live in one specific browser's
// localStorage.

function bufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBuffer(b64url) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Build the versioned share package object from an exported private key. */
export function createSharePackage(privateKeyPkcs8Buffer) {
  return {
    v: 1,
    key: bufferToBase64Url(privateKeyPkcs8Buffer),
  };
}

/** Encode the share package as a URL-safe fragment string. */
export function encodeSharePackage(pkg) {
  const json = JSON.stringify(pkg);
  const bytes = new TextEncoder().encode(json);
  return bufferToBase64Url(bytes.buffer);
}

/** Decode a fragment string back into the share package object. Throws on malformed input. */
export function decodeSharePackage(fragment) {
  let json;
  try {
    const buffer = base64UrlToBuffer(fragment);
    json = new TextDecoder().decode(buffer);
  } catch {
    throw new Error("INVALID_SHARE_PACKAGE");
  }
  let pkg;
  try {
    pkg = JSON.parse(json);
  } catch {
    throw new Error("INVALID_SHARE_PACKAGE");
  }
  if (!pkg || pkg.v !== 1 || typeof pkg.key !== "string" || !pkg.key) {
    throw new Error("INVALID_SHARE_PACKAGE");
  }
  return pkg;
}

/** Get the raw PKCS8 buffer for the ephemeral private key out of a decoded package. */
export function sharePackagePrivateKeyBuffer(pkg) {
  return base64UrlToBuffer(pkg.key);
}

/**
 * Build a full share URL: share id as a query param (not secret -- just an
 * opaque lookup token), ephemeral key material as the fragment (never sent
 * to any server by the browser).
 */
export function buildShareUrl(shareId, pkg) {
  const base = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(shareId)}`;
  if (!pkg) return base;
  return `${base}#${encodeSharePackage(pkg)}`;
}

/**
 * Parse either a full share URL or a bare share id (optionally with a
 * fragment pasted alongside it) into { shareId, fragment }.
 * fragment is null when the pasted input doesn't carry one (legacy link).
 */
export function parseShareUrl(input) {
  const trimmed = input.trim();

  // Split off the fragment first -- works whether the rest is a full URL or a bare id.
  const hashIndex = trimmed.indexOf("#");
  const withoutFragment = hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? null : trimmed.slice(hashIndex + 1) || null;

  try {
    const url = new URL(withoutFragment);
    const fromQuery = url.searchParams.get("share");
    if (fromQuery) return { shareId: fromQuery, fragment };
    // path-style /share/<id>, in case that format is ever used
    const pathMatch = url.pathname.match(/share\/([^/]+)/);
    if (pathMatch) return { shareId: pathMatch[1], fragment };
  } catch {
    // not a full URL -- treat withoutFragment as a bare share id
  }

  return { shareId: withoutFragment, fragment };
}
