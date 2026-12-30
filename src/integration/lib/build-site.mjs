// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Builds the page the checks look at, from the components' source as it
// stands. Run by run, inside the same image a build of the package runs in,
// with no network:
//
//   /source        src/package, as it is in the working copy
//   /installed     the node_modules the last build of the package installed
//   /integration   this folder
//   /out           where the page is written
//
// Nothing is installed here. esbuild and React are the ones the package's
// own build fetched and checked, so a build has to have been run once.
//
// The components are taken from their source, not from a built package: a
// change to the source is in the page the next time this runs.

import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { build } = createRequire('/installed/node_modules/')('esbuild');

mkdirSync('/out/assets', { recursive: true });

await build({
  entryPoints: [
    { in: '/integration/site/main.tsx', out: 'site' },
    { in: '/integration/site/site.css', out: 'site' },
  ],
  outdir: '/out/assets',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome111', 'firefox115', 'safari16.2'],
  jsx: 'automatic',
  minify: false,
  sourcemap: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.png': 'dataurl' },
  // The package by its own name, as a host asks for it, is its source here.
  alias: {
    'dashboard-kaptain-ui-components/style.css': '/source/src/style.css',
    'dashboard-kaptain-ui-components': '/source/src/index.ts',
  },
  // Everything else comes from what the package's build installed.
  nodePaths: ['/installed/node_modules'],
  tsconfig: '/source/tsconfig.json',
  logLevel: 'warning',
});

copyFileSync('/integration/site/index.html', '/out/index.html');
console.log('The page is built');
