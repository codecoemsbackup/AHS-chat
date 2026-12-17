import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { scramjetPath as scramjetV1Path } from "@mercuryworkshop/scramjet-v1/path";
import { controllerPath } from "@mercuryworkshop/scramjet-controller/path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ultravioletPath = path.resolve(
  path.dirname(require.resolve("@titaniumnetwork-dev/ultraviolet")),
  "..",
  "dist",
);
const bareMuxPath = path.dirname(require.resolve("@mercuryworkshop/bare-mux"));
const epoxyTransportPath = path.dirname(
  require.resolve("@mercuryworkshop/epoxy-transport"),
);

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
        { src: `${scramjetV1Path}/scramjet.all.js`, dest: "scramjet-v1" },
        { src: `${scramjetV1Path}/scramjet.sync.js`, dest: "scramjet-v1" },
        { src: `${scramjetV1Path}/scramjet.wasm.wasm`, dest: "scramjet-v1" },
        { src: `${ultravioletPath}/uv.bundle.js`, dest: "ultraviolet" },
        { src: `${ultravioletPath}/uv.client.js`, dest: "ultraviolet" },
        { src: `${ultravioletPath}/uv.handler.js`, dest: "ultraviolet" },
        { src: `${ultravioletPath}/uv.sw.js`, dest: "ultraviolet" },
        { src: `${bareMuxPath}/worker.js`, dest: "baremux" },
        { src: `${epoxyTransportPath}/index.mjs`, dest: "epoxy" },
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
