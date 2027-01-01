import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Standalone build: the library with React, three.js and every other
 * dependency inside, for a page that loads it as one script with no bundler.
 */
export default defineConfig({
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "standalone.js",
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
