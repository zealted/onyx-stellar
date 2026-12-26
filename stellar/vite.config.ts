import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `npm run dev`   -> stand-alone demo page (index.html here), /api/send goes to the local games server.
// `npm run build` -> one file, ../assets/stellar-bets.js, loaded by ../games/stellar-bets.html
export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ["@stellar/stellar-sdk"] }, // one copy only: bindings had an older one
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production"), global: "globalThis" },
  server: { proxy: { "/api/send": "http://localhost:8080" } },
  build: {
    outDir: "../assets",
    emptyOutDir: false, // do NOT wipe the site's assets folder
    lib: {
      entry: "src/main.tsx",
      name: "OnyxStellar",
      formats: ["iife"],
      fileName: () => "stellar-bets.js",
    },
  },
});
