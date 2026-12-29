import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": import.meta.dirname } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    // Node.js runs the engine files as they are, just like the browser.
    server: { deps: { external: [/public\/engines/] } },
  },
});
