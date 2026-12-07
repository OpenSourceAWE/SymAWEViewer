import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { EXAMPLES, example, runOf } from "../test/fixtures";

const LIBRARY = resolve(__dirname, "../src/index.ts");
const PAGES = ["index", "guide", "examples/react", "examples/bytes", "examples/three"];

/**
 * Emits each example structure of the test fixtures as `runs/<name>.arrow`, and
 * the standalone build (`pnpm site` makes it first) as `symawe-viewer.js`.
 */
function servedFiles(): Plugin {
  return {
    name: "served-files",
    generateBundle() {
      for (const name of EXAMPLES) {
        this.emitFile({
          type: "asset",
          fileName: `runs/${name}.arrow`,
          source: runOf(example(name)),
        });
      }
      this.emitFile({
        type: "asset",
        fileName: "symawe-viewer.js",
        source: readFileSync(resolve(__dirname, "../dist/standalone.js")),
      });
    },
  };
}

/**
 * The documentation site: the demo, the guide and its examples, all running
 * SymAWEViewer from `src/` on the fixtures.
 */
export default defineConfig({
  root: __dirname,
  base: "./",
  plugins: [react(), servedFiles()],
  define: { RUN_NAMES: JSON.stringify(EXAMPLES) },
  resolve: {
    alias: { "@symawe/viewer/standalone": LIBRARY, "@symawe/viewer": LIBRARY },
  },
  build: {
    rollupOptions: {
      input: Object.fromEntries(
        PAGES.map((page) => [page, resolve(__dirname, `${page}.html`)]),
      ),
    },
  },
});
