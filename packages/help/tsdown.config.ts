import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig } from 'tsdown';

/**
 * Laid out as @medalsocial/ordering, with one difference: `/react` has no
 * `'use client'`. It is drawn on the server and sends no code to the browser.
 * `verify:paths` checks that.
 */
export default defineConfig({
  entry: { 'core/index': 'src/core/index.ts', 'react/index': 'src/react/index.tsx' },
  unbundle: true,
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  dts: { sourcemap: false },
  sourcemap: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.mts' }),
  exports: false,
  deps: { neverBundle: [/^react/] },
  hooks: {
    'build:done': ({ options }) => copyFile('src/styles.css', join(options.outDir, 'styles.css')),
  },
});
