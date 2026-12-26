// Second build for the pay page. Reuses vite.config.ts, so any fixes there (one copy of the Stellar SDK) apply here too.
import { mergeConfig } from "vite";
import base from "./vite.config";

export default mergeConfig(base, {
  build: {
    lib: { entry: "src/pay-main.tsx", name: "OnyxPay", formats: ["iife"], fileName: () => "stellar-pay.js" },
  },
});
