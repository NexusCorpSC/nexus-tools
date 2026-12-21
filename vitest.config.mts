import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": at("./"),
      // Next le remplace à la compilation ; hors de Next, il refuse l'import.
      "server-only": at("./tests/empty.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/mongo.ts"],
    // Une base par fichier de tests, vidée avant chaque test.
    setupFiles: ["tests/setup.ts"],
    testTimeout: 20_000,
  },
});
