import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { EXAMPLES, example, runOf } from "../test/fixtures";

/** Emits each example structure of the test fixtures as `runs/<name>.arrow`. */
function fixtureRuns(): Plugin {
  return {
    name: "fixture-runs",
    generateBundle() {
      for (const name of EXAMPLES) {
        this.emitFile({
          type: "asset",
          fileName: `runs/${name}.arrow`,
          source: runOf(example(name)),
        });
      }
    },
  };
}

/** The documentation page: SymAWEViewer from `src/` running on the fixtures. */
export default defineConfig({
  root: __dirname,
  base: "./",
  plugins: [react(), fixtureRuns()],
  define: { RUN_NAMES: JSON.stringify(EXAMPLES) },
});
