// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The moment shown: the page opens at now and follows it, a tap on the graph
// holds a moment, the arrows step from one change to the next, a deploy's
// mark goes to the deploy and says what it was, and the tracking button
// glides back to now. The address says the moment all along.

import { open, sleep } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, asked, bar, graph, near } from '../lib/page.mjs';

const page = await open(SIZES.desktop);

for (const name of ['desktop', 'phone']) {
  await page.size(SIZES[name]);
  await page.fresh(SHOP);
  const opened = await bar(page);
  equal([opened.track, opened.asOf, asked(opened, 'at')], ['Tracking', 'now', null], name + ': opens at now, following it, with no moment in the address');
  ok(near(opened.cursor, 1, 0.01), name + ': the line at the moment shown is at the right-hand end', opened.cursor);
  ok(opened.deploys > 0, name + ': the graph has deploy marks', opened.deploys);

  // A tap a third of the way along. A tap near a step or a deploy goes to
  // that exactly, so the line may land a little off where the tap was.
  const plot = await graph(page);
  await page.click(plot.left + plot.width * 0.33, plot.y);
  const tapped = await bar(page);
  equal(tapped.track, 'Static', name + ': a tap on the graph holds the moment');
  ok(near(tapped.cursor, 0.33, 0.03), name + ': and the line is where the tap was', tapped.cursor);
  ok(asked(tapped, 'at') !== null && tapped.asOf !== 'now', name + ': the address and the bar say the moment', { at: asked(tapped, 'at'), asOf: tapped.asOf });

  // The change before, the one before that, and back: the same moment twice.
  await page.press('.step-pick button[aria-label="Previous change"]');
  const one = await bar(page);
  await page.press('.step-pick button[aria-label="Previous change"]');
  const two = await bar(page);
  await page.press('.step-pick button[aria-label="Next change"]');
  const back = await bar(page);
  ok(Date.parse(asked(one, 'at')) < Date.parse(asked(tapped, 'at')), name + ': the arrow back steps to an earlier moment', asked(one, 'at'));
  ok(Date.parse(asked(two, 'at')) < Date.parse(asked(one, 'at')), name + ': and again to one earlier still', asked(two, 'at'));
  equal(asked(back, 'at'), asked(one, 'at'), name + ': the arrow forward returns to the change between');

  // A deploy's mark: the moment goes to the deploy, and the graph says it.
  const mark = JSON.parse(
    await page.evaluate(`(() => {
      const marks = [...document.querySelectorAll('.tg-mark')];
      const one = marks[Math.floor(marks.length / 2)].getBoundingClientRect();
      return JSON.stringify({ x: one.left + one.width / 2, y: one.top + one.height / 2 });
    })()`),
  );
  await page.click(mark.x, mark.y);
  const deploy = await bar(page);
  ok(/ \d+\.\d+\.\d+/.test(deploy.says), name + ': on a deploy\'s mark the graph says the version deployed', deploy.says);
  if (name === 'desktop') figure('at a deploy the graph says: ' + deploy.says);

  // Tracking again: the bar glides back, a second for each week, and is at now.
  await page.press('.track-btn');
  let gliding = await bar(page);
  for (let waited = 0; waited < 12 && gliding.asOf !== 'now'; waited++) {
    await sleep(500);
    gliding = await bar(page);
  }
  equal([gliding.track, gliding.asOf, asked(gliding, 'at')], ['Tracking', 'now', null], name + ': the tracking button glides back to now, and the moment leaves the address');
}

finish(page);
await page.close();
