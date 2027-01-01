import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

/**
 * Library build. Everything a host application also uses stays external so a
 * consumer never ends up with two copies of three.js in one bundle.
 */
export default defineConfig({
  plugins: [react()],
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "SymAWEViewer.js",
    },
    rollupOptions: {
      external: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "three",
        "@react-three/fiber",
        "@react-three/drei",
        "apache-arrow",
        "mediabunny",
        "yaml",
        /^@noble\/hashes/,
      ],
    },
  },
  test: {
    // [ms] The first test of a file also pays for loading three.js and React.
    testTimeout: 30_000,
    // Their ES builds, which share the tests' three.js and React contexts; the CommonJS
    // builds Node resolves them to load copies of their own.
    alias: [
      ["fiber", "dist/react-three-fiber.esm.js"],
      ["drei", "index.js"],
      ["test-renderer", "dist/react-three-test-renderer.esm.js"],
    ].map(([name, entry]) => ({
      find: new RegExp(`^@react-three/${name}$`),
      replacement: `@react-three/${name}/${entry}`,
    })),
    server: { deps: { inline: [/@react-three/] } },
  },
});
