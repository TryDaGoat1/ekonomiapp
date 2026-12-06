import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { target: "es2022", outDir: "dist", chunkSizeWarningLimit: 1200 },
  test: { include: ["test/**/*.test.ts"], environment: "node" },
} as never);
