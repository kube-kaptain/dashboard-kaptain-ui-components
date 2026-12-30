// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Pictures of the page in its main states, on each screen, for looking at.
// Nothing is checked: this is for the things a check cannot say, such as
// whether it looks right. Run by run, as "run shots".

import { open } from './browser.mjs';
import { SHOP, SIZES, graph, openDetail, openMetrics } from './page.mjs';

const page = await open(SIZES.desktop);
const taken = [];
const shot = async (name) => taken.push(await page.shot(name));

for (const name of Object.keys(SIZES)) {
  await page.size(SIZES[name]);

  await page.fresh(SHOP);
  await shot(name + '-1-now');

  await page.fresh(SHOP + '&scale=log');
  await shot(name + '-2-logarithmic');

  await page.fresh(SHOP);
  await openDetail(page);
  await shot(name + '-3-detail');

  await page.fresh(SHOP);
  const plot = await graph(page);
  if (SIZES[name].phone) await page.swipe(plot.left + plot.width * 0.4, plot.y, plot.left + plot.width * 0.6, plot.y);
  else await page.drag(plot.left + plot.width * 0.4, plot.left + plot.width * 0.6, plot.y);
  await shot(name + '-4-window');

  if (await page.where('.menu-btn')) {
    await page.press('.menu-btn');
    await shot(name + '-5-menu');
  }

  await page.fresh(SHOP);
  if (await openMetrics(page)) await shot(name + '-6-metrics');

  await page.fresh(SHOP + '&from=2026-12-20T00:00:00Z&to=2026-12-21T00:00:00Z');
  if (await openMetrics(page)) await shot(name + '-7-metrics-of-a-day');
}

await page.close();
console.log(taken.filter((file) => file).length + ' pictures taken');
