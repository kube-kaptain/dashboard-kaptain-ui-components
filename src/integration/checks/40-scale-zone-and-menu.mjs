// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The scale, the zone times are written in, and where a bar keeps them: on
// itself where it has room, and behind its menu button where it has not.
// Both are the reader's choice, and are remembered from one visit to the next.

import { open } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, asked, bar, near } from '../lib/page.mjs';

const has = (state, piece) => state.shown.some((each) => each.indexOf(piece) === 0);
const page = await open(SIZES.desktop);

// --- A wide bar: everything on it ---
await page.fresh(SHOP);
const wide = await bar(page);
ok(has(wide, 'scale-flip') && has(wide, 'zone-pick') && has(wide, 'time-ends'), 'desktop: the scale, the zone and the window\'s ends are on the bar', wide.shown);
ok(!has(wide, 'menu-btn'), 'desktop: and there is no menu button');
equal(asked(wide, 'scale'), null, 'the page opens on the linear scale, which the address does not say');
ok(wide.marks.indexOf('start') === 0 && wide.marks[wide.marks.length - 1] === 'now' && / (Nov|Dec|Jan)/.test(wide.marks[1]), 'linear: the marks are dates', wide.marks);

await page.press('.scale-flip');
const log = await bar(page);
equal(asked(log, 'scale'), 'log', 'the scale button flips it, and the address says so');
ok(log.marks.some((mark) => / ago$/.test(mark)), 'logarithmic: the marks say how long ago', log.marks);
equal(log.sliderWide, wide.sliderWide, 'the slider is as long on either scale');
figure('logarithmic: ' + log.marks.join(' / '));

// Remembered: opened again with nothing in the address, it is still chosen.
await page.goto(SHOP);
equal(asked(await bar(page), 'scale'), 'log', 'the scale chosen is remembered for the next visit');

// The zone. What the reader's own is depends on the machine, so what is
// held to here is only that it is chosen, kept, and changes what is named.
await page.fresh(SHOP + '&from=2026-12-20T00:00:00Z&to=2026-12-21T00:00:00Z');
const utc = await bar(page);
equal(utc.ends, ['2026-12-20T00:00', '2026-12-21T00:00'], 'in UTC the window\'s ends are named as the address has them');
await page.press('.zone-pick .seg button:not(.is-on)');
const local = await bar(page);
const ahead = await page.evaluate(`-new Date(Date.parse('2026-12-20T00:00:00Z')).getTimezoneOffset()`);
const expected = await page.evaluate(`(() => { const at = new Date(Date.parse('2026-12-20T00:00:00Z')); const two = (n) => (n < 10 ? '0' : '') + n; return at.getFullYear() + '-' + two(at.getMonth() + 1) + '-' + two(at.getDate()) + 'T' + two(at.getHours()) + ':' + two(at.getMinutes()); })()`);
equal(local.ends[0], expected, 'in the reader\'s own zone they are named by the reader\'s own clock');
equal([asked(local, 'from'), asked(local, 'to')], [asked(utc, 'from'), asked(utc, 'to')], 'and the window itself is where it was');
equal(await page.evaluate(`document.querySelector('.zone-pick .seg button.is-on').innerText`), 'Local', 'the zone button says which is chosen');
figure('this machine is ' + ahead + ' minutes ahead of UTC');
await page.goto(SHOP);
equal(await page.evaluate(`document.querySelector('.zone-pick .seg button.is-on').innerText`), 'Local', 'the zone chosen is remembered for the next visit');

// --- A narrow bar: behind its menu ---
await page.size(SIZES.phone);
await page.fresh(SHOP);
const narrow = await bar(page);
ok(has(narrow, 'menu-btn') && !has(narrow, 'scale-flip') && !has(narrow, 'zone-pick') && !has(narrow, 'time-ends'), 'phone: the bar has a menu button in their place', narrow.shown);
ok(has(narrow, 'step-pick') && has(narrow, 'track-btn'), 'phone: and keeps tracking and the steps on itself');
equal(narrow.menu, false, 'phone: the menu is shut until asked for');

await page.press('.menu-btn');
const opened = await bar(page);
equal(opened.menu, true, 'phone: the menu button opens it');
const said = await page.evaluate(`document.querySelector('.time-menu').innerText.replace(/\\s+/g, ' ')`);
ok(/Scale/i.test(said) && /From/i.test(said) && /To/i.test(said) && /Times in/i.test(said), 'phone: it holds the scale, the window\'s ends and the zone', said);
equal(opened.ends.length, 2, 'phone: with both ends to name');
const menu = await page.where('.time-menu');
ok(menu.left === 0 && menu.right === SIZES.phone.width && menu.bottom <= opened.top + 3 && menu.top > 0, 'phone: it opens over the page, on top of the bar', { menu, barTop: opened.top });
await page.shot('phone-menu');

await page.press('.time-menu .time-menu-row .seg button:not(.is-on)');
equal(asked(await bar(page), 'scale'), 'log', 'phone: a scale picked in the menu is chosen');
// The page is following now: a start named leaves the window ending at now,
// and following it, so the address says how long it is and not where it is.
await page.setValue('.time-menu .time-end input', 0, '2026-12-01T00:00');
const started = await bar(page);
const long = Number(asked(started, 'span'));
ok(started.track === 'Tracking' && near(long, (Date.now() - Date.parse('2026-12-01T00:00:00Z')) / 1000, 120), 'phone: a start named in the menu is the window\'s start, up to now', started.query);
ok((await page.where('.time-menu .zoom-out')) !== null, 'phone: with a window, the menu has the way back as well');

// Three ways out: its own X, the button that opened it, and the page above.
const x = await page.where('.time-menu-x');
ok(x !== null && x.right > SIZES.phone.width - 60 && x.top - menu.top < 80, 'phone: the menu has an X at its top right', x);
await page.press('.time-menu-x');
equal((await bar(page)).menu, false, 'phone: which shuts it');
await page.press('.menu-btn');
await page.press('.menu-btn');
equal((await bar(page)).menu, false, 'phone: as does the button that opened it');
await page.press('.menu-btn');
await page.click(SIZES.phone.width / 2, 120);
equal((await bar(page)).menu, false, 'phone: and a tap on the page above');

finish(page);
await page.close();
