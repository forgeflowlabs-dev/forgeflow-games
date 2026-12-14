import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Same Supabase project as forgeflowgames.com (public registry + auth + XP). The publishable key is public by
// design (it ships in every browser bundle of the main portal too); it is the same default seedFetch.ts uses.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://qkidwgyapmitrdxnavmi.supabase.co";
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_OY39hagVV9OObItwE2VYoA_YuAu0FPZ";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@ffg": here("../../src"), // shared, UNCHANGED portal logic: auth + XP, game bridge, save merge, registry types
      "@": here("./src"),
    },
    dedupe: ["react", "react-dom", "@supabase/supabase-js"],
  },
  define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(SUPABASE_URL),
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(SUPABASE_KEY),
  },
  server: { fs: { allow: [here("../..")] } },
  build: {
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          motion: ["motion/react"],
          supabase: ["@supabase/supabase-js"],
        },
      },
    },
  },
});
