import { defineConfig } from "vitest/config";

// `npm test` : tests unitaires (src). Les règles Firestore ont besoin de l'émulateur : `npm run test:rules`.
export default defineConfig({
  test: { include: ["src/**/*.test.ts", "netlify/lib/**/*.test.ts", "tests/api/**/*.test.ts"] },
});
