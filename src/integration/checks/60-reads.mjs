// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// What the page asks the api for, and how it copes when the answer is slow
// or does not come: the graph's history is read a day at a time so that a
// browser keeps the days, how far history goes is asked for by itself once
// the page looks at the past, and the graph has its room before its data
// and fills in when a read that failed is tried again.

import { open, sleep } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, bar, counts, graph } from '../lib/page.mjs';

const page = await open(SIZES.phone);

// --- A day at a time, and kept ---
let before = await counts();
await page.fresh(SHOP);
let after = await counts();
const days = after.keptAndSent - before.keptAndSent;
ok(days > 5, 'first visit: each past day is asked for by itself, and sent to be kept', days);
equal(after.upToNow - before.upToNow, 1, 'first visit: and today, which runs up to now, once');
const drawn = await bar(page);
ok(drawn.graph !== null && drawn.deploys > 0, 'first visit: the graph is drawn from them', drawn.says);

before = after;
await page.reload();
after = await counts();
equal([after.keptAndSent - before.keptAndSent, after.notChanged - before.notChanged], [0, days], 'a reload: every past day is answered "not changed", and none sent again');
equal(after.upToNow - before.upToNow, 1, 'a reload: only today is read afresh');
equal((await bar(page)).deploys, drawn.deploys, 'a reload: the graph is the same');
figure(days + ' days of history: read once, then kept by the browser');

// --- How far history goes ---
before = await counts();
const plot = await graph(page);
await page.click(plot.left + plot.width * 0.4, plot.y, 1200);
after = await counts();
ok(after.history - before.history >= 1, 'looking at the past: how far history goes is asked for by itself', after.history - before.history);
ok(page.requests().some((each) => /\/overview\?.*at=/.test(each.url)), 'looking at the past: with the overview of that moment');
const past = await bar(page);
ok(past.marks.length >= 3 && past.graph !== null, 'looking at the past: the bar keeps its whole length', past.marks);

// --- Room before data, and a read tried again ---
// The page opens on a held moment with the timeline out of reach. Nothing
// reads now again while a moment is held, so only the page's own second
// try can bring the graph in.
await page.block(['*/timeline*']);
await page.fresh(SHOP + '&at=2026-12-20T00:00:00Z', 3000);
const waiting = await bar(page);
ok(waiting.graph !== null, 'with no timeline yet: the graph has its room all the same');
ok(/Pods ?0/.test(waiting.says) && waiting.deploys === 0, 'with no timeline yet: and draws nothing in it', waiting.says);
equal(waiting.high, drawn.high, 'with no timeline yet: the bar is as tall as it will be');
await page.block([]);
let filled = waiting;
let waited = 0;
for (; waited < 25 && filled.deploys === 0; waited++) {
  await sleep(1000);
  filled = await bar(page);
}
ok(filled.deploys > 0, 'once it can be reached: the graph fills in with nothing touched', filled.says);
equal(filled.high, waiting.high, 'once it can be reached: and nothing moves');
figure('a read that failed was tried again after ' + waited + ' seconds');

finish(page);
await page.close();
