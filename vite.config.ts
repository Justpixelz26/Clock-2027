import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
const origin = process.env.SITE_ORIGIN || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
export default defineConfig({
  plugins: [react(), { name: "origin", transformIndexHtml: (h) => h.replaceAll("__ORIGIN__", origin) }],
  server: { proxy: { "/api": "http://localhost:8788" } }, build: { target: "es2022" },
});
