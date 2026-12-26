import { defineConfig } from "vite";
export default defineConfig({
  resolve: { dedupe: ["@stellar/stellar-sdk"] },
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production"), global: "globalThis" },
  build: {
    outDir: "../assets", emptyOutDir: false,
    lib: { entry: "src/vault-wallet.ts", name: "OnyxVault", formats: ["iife"], fileName: () => "vault-wallet.js" },
  },
});
