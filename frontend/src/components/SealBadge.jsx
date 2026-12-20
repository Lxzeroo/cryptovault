export default function SealBadge({ fingerprint }) {
  if (!fingerprint) return null;
  return (
    <details className="file-fingerprint">
      <summary>File fingerprint (SHA-256)</summary>
      <code>{fingerprint}</code>
    </details>
  );
}
