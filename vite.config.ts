/// <reference types="vitest/config" />
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

import { localData } from "./vite-plugins/local-data.ts"

// Your real data lives in the gitignored data/ folder (or EXPENSAUR_DATA_DIR) and is only served by the dev server.
const dataDir = resolve(process.env.EXPENSAUR_DATA_DIR ?? resolve(import.meta.dirname, "data"))

// Production pages may only talk to the GitHub API: no third-party scripts, fonts or trackers.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.github.com",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'none'",
  "object-src 'none'",
].join("; ")

const contentSecurityPolicy = (): Plugin => ({
  name: "expen-saur-csp",
  apply: "build",
  transformIndexHtml: (html) => html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
})

export default defineConfig({
  base: process.env.VITE_BASE ?? "/expen-saur/",
  plugins: [react(), tailwindcss(), localData(dataDir), contentSecurityPolicy()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    chunkSizeWarningLimit: 1000,
  },
  test: {
    environment: "node",
  },
})
