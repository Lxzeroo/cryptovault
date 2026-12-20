import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const api = new URL(env.VITE_API_URL || "http://localhost:8000");
  if (api.protocol !== "https:" && !(api.protocol === "http:" && ["localhost", "127.0.0.1"].includes(api.hostname))) {
    throw new Error("VITE_API_URL must use HTTPS outside local development.");
  }
  return {
    plugins: [react(), {
      name: "production-csp",
      apply: "build",
      transformIndexHtml() {
        return [{
          tag: "meta", injectTo: "head-prepend",
          attrs: {
            "http-equiv": "Content-Security-Policy",
            content: "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
              "base-uri 'none'; form-action 'none'; connect-src " + api.origin,
          },
        }];
      },
    }],
    build: { assetsInlineLimit: 0 },
    server: { port: 5173 },
  };
});
