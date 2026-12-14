import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import { fileURLToPath } from "node:url";
import tailwindcss from "tailwindcss";
import { defineConfig } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": here("./src") } },
  css: { postcss: { plugins: [tailwindcss({ config: here("./tailwind.config.ts") }), autoprefixer()] } },
  server: { port: 5173, proxy: { "/api": `http://localhost:${process.env.PORT || 3000}` } },
});
