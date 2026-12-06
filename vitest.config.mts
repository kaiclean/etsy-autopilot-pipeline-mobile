import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    env: {
      PGLITE_DIR: "memory://",
      RESEARCH_GOOGLE_TRENDS: "false",
      DEMO_MODE: "true",
      PUBLISH_MODE: "dry-run",
      DATABASE_URL: "",
      BRAIN_VAULT_DIR: path.resolve(import.meta.dirname, "tests/fixtures/brain-vault"),
      BRAIN_THUMBS_DIR: path.resolve(import.meta.dirname, "tests/fixtures/brain-thumbs"),
    },
  },
});
