// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// build.mjs - Bundle the package, or its tests.
//
//   node build.mjs        the package, into dist/
//   node build.mjs test   the tests, into dist-test/
//
// The package is one module and one stylesheet. React is left out of it: the
// host brings its own. The types are written separately, by tsc.

import { readdirSync } from 'node:fs';
import { build } from 'esbuild';

const shared = {
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  loader: { '.png': 'dataurl' },
  logLevel: 'info',
};

if (process.argv[2] === 'test') {
  const tests = readdirSync('test')
    .filter((name) => /\.test\.tsx?$/.test(name))
    .map((name) => 'test/' + name);
  await build({
    ...shared,
    entryPoints: tests,
    outdir: 'dist-test',
    outExtension: { '.js': '.mjs' },
    platform: 'node',
    target: 'node22',
    // React is CommonJS, and asks for its own parts with require.
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
} else {
  await build({
    ...shared,
    entryPoints: ['src/index.ts'],
    outfile: 'dist/index.js',
    platform: 'browser',
    target: 'es2020',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
  });
  await build({
    entryPoints: ['src/style.css'],
    outfile: 'dist/style.css',
    bundle: true,
    // Nesting is written out in full for browsers without it. These are the
    // oldest that mix colours, which the stylesheet does throughout.
    target: ['chrome111', 'firefox115', 'safari16.2'],
    logLevel: 'info',
  });
}
