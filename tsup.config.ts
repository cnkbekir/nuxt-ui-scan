import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    cli: 'src/cli.ts',
    eslint: 'src/eslint/index.ts',
    nuxt: 'src/nuxt/module.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'node18',
  // The four entries share the scan engine: one copy on disk, and one in memory when a process loads two of them.
  splitting: true,
  sourcemap: true,
  outDir: 'dist',
});
