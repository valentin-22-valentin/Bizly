import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Built into ../web/firma, which the Python server hands out.
export default defineConfig({
  base: "/firma/",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { outDir: "../web/firma", emptyOutDir: true, chunkSizeWarningLimit: 1200 },
});
