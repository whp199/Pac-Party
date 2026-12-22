import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { outDir: 'dist-web', target: 'chrome140', chunkSizeWarningLimit: 2000, assetsInlineLimit: 0 },
  server: { host: '127.0.0.1' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
