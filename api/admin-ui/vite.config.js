import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// The admin app is served under /admin by Express, and its built files go into
// ../public/admin-dist so the Node server can ship them in production.
// In dev, `npm run dev` runs Vite on :5173 and proxies API + image calls to :3000.
export default defineConfig({
  base: "/admin/",
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  build: {
    outDir: path.resolve(__dirname, "../public/admin-dist"),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
      "/images": "http://localhost:3000",
      "/login": "http://localhost:3000",
    },
  },
});
