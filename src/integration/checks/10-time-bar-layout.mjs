// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar fits whatever it is given: on each screen and on each scale,
// nothing on it lies over anything else, its marks do not run into one
// another or off its ends, and the graph over it runs exactly as far as the
// slider's thumb can go, so that a moment is at the one place in both.

import { open } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, bar, near } from '../lib/page.mjs';

const page = await open(SIZES.desktop);

for (const name of Object.keys(SIZES)) {
  await page.size(SIZES[name]);
  for (const scale of ['linear', 'log']) {
    await page.fresh(SHOP + (scale === 'log' ? '&scale=log' : ''));
    const at = await bar(page);
    const what = name + ', ' + scale;
    equal([at.clashes, at.overlaps, at.outside], [0, 0, 0], what + ': controls over one another, marks into one another, marks off the ends');
    ok(at.graph !== null && near(at.graph[0], at.travel[0]) && near(at.graph[1], at.travel[1]), what + ': the graph runs as far as the thumb can go', { graph: at.graph, travel: at.travel });
    ok(at.marks.length >= 3, what + ': the bar has marks', at.marks);
    if (scale === 'linear') figure(name + ': bar ' + at.high + ' high, slider ' + at.sliderWide + ' wide, marks ' + at.marks.join(' / '));
  }
}

// A narrow bar keeps its buttons and the moment shown on one line, down to
// the narrowest phone still in common use.
for (const name of ['phone', 'small']) {
  await page.size(SIZES[name]);
  await page.fresh(SHOP);
  const at = await bar(page);
  ok(at.narrow, name + ': the bar is laid out for a narrow screen');
  equal(at.lines, 1, name + ': its buttons and the moment shown are on one line');
}

// Each mark under the slider is under where the graph puts that moment:
// press one, and the line at the moment shown is over it.
for (const name of ['desktop', 'phone']) {
  await page.size(SIZES[name]);
  for (const scale of ['linear', 'log']) {
    await page.fresh(SHOP + (scale === 'log' ? '&scale=log' : ''));
    const off = JSON.parse(
      await page.evaluate(`(async () => {
        const shown = (each) => getComputedStyle(each).display !== 'none' && each.getBoundingClientRect().width > 0;
        const found = [];
        for (const tick of [...document.querySelectorAll('.time-tick')].filter(shown).slice(1, -1)) {
          const mark = tick.getBoundingClientRect();
          tick.click();
          await new Promise((done) => setTimeout(done, 120));
          const cursor = document.querySelector('.tg-cursor').getBoundingClientRect();
          found.push(Math.round(Math.abs((mark.left + mark.right) / 2 - (cursor.left + cursor.right) / 2) * 10) / 10);
        }
        return JSON.stringify(found);
      })()`),
    );
    ok(off.length > 0 && off.every((each) => each <= 1), name + ', ' + scale + ': every inner mark is under the graph\'s line for it, to the pixel', off);
  }
}

// The slider keeps its length whatever the buttons beside it say.
for (const name of ['desktop', 'phone']) {
  await page.size(SIZES[name]);
  await page.fresh(SHOP);
  const before = await bar(page);
  await page.press('.track-btn');
  const after = await bar(page);
  equal([before.track, after.track], ['Tracking', 'Static'], name + ': the tracking button says which it is');
  equal(after.sliderWide, before.sliderWide, name + ': the slider is as long for one as for the other');
}

// The page is wider than a phone's screen, and scrolls sideways under the
// bar. The bar stays as wide as the screen.
await page.size(SIZES.phone);
await page.fresh(SHOP);
const scrolled = await page.evaluate(`(() => { const wide = document.querySelector('.dk-wide'); wide.scrollLeft = wide.scrollWidth; return Math.round(wide.scrollLeft); })()`);
const still = await bar(page);
ok(scrolled > 100, 'phone: the page scrolls sideways', scrolled);
equal([still.barLeft, still.barRight], [0, SIZES.phone.width], 'phone: the bar still fills the screen');

finish(page);
await page.close();
