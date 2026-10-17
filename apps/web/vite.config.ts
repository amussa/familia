import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // o desenho da árvore é calculado num worker (tree/layoutInWorker.ts), como módulo
  worker: { format: "es" },
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:3000" },
  },
});
