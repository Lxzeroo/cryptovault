import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const metadataOrigin = "https://cryptovault-navy.vercel.app";
const defaultSite = "https://linkloom-share.pages.dev";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const site = new URL(env.VITE_SITE_URL || defaultSite);
  if (site.protocol !== "https:" || site.pathname !== "/" || site.search || site.hash || site.username || site.password) {
    throw new Error("VITE_SITE_URL must be the public HTTPS origin.");
  }
  const verification = process.env.GOOGLE_SITE_VERIFICATION?.trim();
  if (verification && !/^[A-Za-z0-9_-]+$/.test(verification)) {
    throw new Error("GOOGLE_SITE_VERIFICATION must contain only the Search Console verification value.");
  }
  const api = new URL(env.VITE_API_URL || "http://localhost:8000");
  if (api.protocol !== "https:" && !(api.protocol === "http:" && ["localhost", "127.0.0.1"].includes(api.hostname))) {
    throw new Error("VITE_API_URL must use HTTPS outside local development.");
  }
  if (mode === "android" && (site.origin !== defaultSite || !env.VITE_API_URL
    || api.protocol !== "https:" || api.origin === site.origin)) {
    throw new Error("Android builds require the Linkloom Pages origin and a separate HTTPS VITE_API_URL.");
  }
  return {
    plugins: [react(), {
      name: "production-csp",
      apply: "build",
      transformIndexHtml(html) {
        const tags = [{
          tag: "meta", injectTo: "head-prepend",
          attrs: {
            "http-equiv": "Content-Security-Policy",
            content: "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
              "base-uri 'none'; form-action 'none'; connect-src " + api.origin,
          },
        }];
        if (verification) tags.push({
          tag: "meta", injectTo: "head",
          attrs: { name: "google-site-verification", content: verification },
        });
        return { html: html.replaceAll(metadataOrigin, site.origin), tags };
      },
      generateBundle() {
        this.emitFile({
          type: "asset", fileName: "robots.txt",
          source: "User-agent: *\nAllow: /\n\nSitemap: " + site.origin + "/sitemap.xml\n",
        });
        this.emitFile({
          type: "asset", fileName: "sitemap.xml",
          source: '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
            "  <url><loc>" + site.origin + "/</loc></url>\n</urlset>\n",
        });
      },
    }],
    build: { assetsInlineLimit: 0, ...(mode === "android" && { outDir: "dist-android", target: "chrome90" }) },
    server: { port: 5173 },
  };
});
