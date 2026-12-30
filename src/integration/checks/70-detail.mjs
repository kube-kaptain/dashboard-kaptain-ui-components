// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The detail of a cell: it opens over the bottom of the grid, which keeps
// its height, and over the key, which gives it its room. It says so where
// what it shows of use was read at another moment than the one asked about.

import { open } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, near, openDetail } from '../lib/page.mjs';

const stage = `(() => {
  const box = (selector) => { const found = document.querySelector(selector); if (!found) return null; const r = found.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
  return JSON.stringify({ grid: box('.grid-wrap'), detail: box('.stage .detail'), key: box('.foot'), bar: box('.timebar'), warning: !!document.querySelector('.stage .detail .use-elsewhen'), warned: (document.querySelector('.stage .detail .use-elsewhen') || {}).innerText || '' });
})()`;

const page = await open(SIZES.desktop);

for (const name of ['desktop', 'phone']) {
  await page.size(SIZES[name]);
  await page.fresh(SHOP);
  const before = JSON.parse(await page.evaluate(stage));
  ok(before.key !== null && before.detail === null, name + ': the key is under the grid, and no detail is open');

  // The first column's use was read at the moment asked about.
  ok(await openDetail(page, 0), name + ': a cell opens its detail');
  const opened = JSON.parse(await page.evaluate(stage));
  equal(opened.key, null, name + ': the key gives its room to the detail');
  ok(near(opened.detail[1], opened.bar[0], 2), name + ': which runs down to the time bar', opened);
  equal(opened.grid[0], before.grid[0], name + ': the grid stays where it was');
  ok(opened.detail[0] > opened.grid[0] + 40, name + ': with its header and a row still showing above the detail', opened);
  equal(opened.warning, false, name + ': a cell whose use is of the moment shown carries no warning');
  if (name === 'desktop') figure('the detail is ' + (opened.detail[1] - opened.detail[0]) + ' high over a grid of ' + (opened.grid[1] - opened.grid[0]));

  await page.key('Escape', 27);
  const closed = JSON.parse(await page.evaluate(stage));
  ok(closed.detail === null && closed.key !== null, name + ': Escape closes the detail, and the key is back');
}

// The second column's use was read the day before: the stand-in says so, as
// the api does of an environment whose latest reading is from another moment.
await page.size(SIZES.desktop);
await page.fresh(SHOP);
ok(await openDetail(page, 1), 'a cell of the second column opens its detail');
const stale = JSON.parse(await page.evaluate(stage));
ok(stale.warning && /Not from this moment/.test(stale.warned), 'use read at another moment is said to be', stale.warned);
figure(stale.warned.replace(/\s+/g, ' ').trim());

finish(page);
await page.close();
