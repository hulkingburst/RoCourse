import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Same aliases as tsconfig.json, so tests import modules the way the app does. */
const src = fileURLToPath(new URL("./src", import.meta.url));
const content = fileURLToPath(new URL("./content", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": src,
      "@content": content,
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
