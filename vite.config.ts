import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { controllerPath } from "@mercuryworkshop/scramjet-controller/path";

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      structured: false,
      targets: [
        { src: `${scramjetPath}/scramjet.js`, dest: "scramjet" },
        { src: `${scramjetPath}/scramjet.wasm`, dest: "scramjet" },
        { src: `${controllerPath}/controller.api.js`, dest: "controller" },
        { src: `${controllerPath}/controller.inject.js`, dest: "controller" },
        { src: `${controllerPath}/controller.sw.js`, dest: "controller" },
      ],
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
