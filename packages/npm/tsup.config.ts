import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  target: 'node20',
  // The CommonJS build needs `import.meta.url` to load the extractor lazily.
  shims: true,
  dts: true,
  sourcemap: true,
  clean: true,
});
