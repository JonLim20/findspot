import { defineConfig } from 'vitest/config';

// Relative paths let the same build work at any address, including
// https://<user>.github.io/<repository>/.
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/unit/**/*.test.ts'], setupFiles: ['tests/unit/setup.ts'] },
});
