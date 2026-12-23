#!/usr/bin/env node
// Checks the BUILT entries, after `pnpm build`:
// 1. `dist/core` runs in bare Node and imports no package.
// 2. `dist/react` imports only React and has no 'use client' and no hooks: it
//    is drawn on the server and sends no code to the browser.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dist = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'dist');
/** @type {string[]} */
const errors = [];

const packagesIn = (/** @type {string} */ source) =>
  [...source.matchAll(/(?:^|[;\s])(?:import|export)\s*(?:[^'"]*?from\s*)?["']([^"']+)["']/g)]
    .map((match) => match[1])
    .filter((name) => !name.startsWith('.'));

const modules = (/** @type {string} */ folder) =>
  readdirSync(join(dist, folder), { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.mjs'))
    .map((file) => ({
      file: `${folder}/${file}`,
      source: readFileSync(join(dist, folder, file), 'utf8'),
    }));

for (const { file, source } of modules('core'))
  for (const name of packagesIn(source)) errors.push(`dist/${file} imports «${name}»`);

for (const { file, source } of modules('react')) {
  if (/['"]use client['"]/.test(source)) errors.push(`dist/${file} is a client module`);
  if (/\buse(State|Effect|Ref|Context|Reducer)\b/.test(source))
    errors.push(`dist/${file} uses a hook`);
  for (const name of packagesIn(source))
    if (name !== 'react' && name !== 'react/jsx-runtime')
      errors.push(`dist/${file} imports «${name}»`);
}

const core = await import(pathToFileURL(join(dist, 'core/index.mjs')).href);
if (core.createHelp({ key: 'pk_help_demo' }).href('nb', 'a/b') !== '/nb/docs/a/b')
  errors.push('dist/core: href did not give /nb/docs/a/b');

if (errors.length > 0) {
  for (const error of errors) console.error(`[verify-core-runtime] ${error}`);
  process.exit(1);
}
console.log('[verify-core-runtime] OK');
