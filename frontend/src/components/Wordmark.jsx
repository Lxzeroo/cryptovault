export default function Wordmark() {
  return (
    <picture className="wordmark">
      <source media="(prefers-color-scheme: dark)" srcSet="/cryptovault-logo-dark.webp" />
      <img src="/cryptovault-logo.webp" alt="CryptoVault" width="560" height="118" />
    </picture>
  );
}
