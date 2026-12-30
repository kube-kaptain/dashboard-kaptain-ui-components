// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The window: a stretch of the graph marked out, by a mouse or a finger,
// becomes what the bar covers. The arrows at its ends move it along, naming
// an end sets that end, stepping out of it takes it with the moment, and the
// address says it, so that a link opens on the same stretch.

import { open } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, asked, bar, graph, near } from '../lib/page.mjs';

const HOUR = 3600000;
const span = (state) => Date.parse(asked(state, 'to')) - Date.parse(asked(state, 'from'));
// Two windows are the same one if their ends are within a couple of seconds:
// the address says an end to the second, and half a window is not always a
// whole number of them.
const sameWindow = (one, other) => near(Date.parse(asked(one, 'from')), Date.parse(asked(other, 'from')), 2000) && near(Date.parse(asked(one, 'to')), Date.parse(asked(other, 'to')), 2000);

const page = await open(SIZES.desktop);
await page.fresh(SHOP);
const whole = await bar(page);

// --- Marking out a stretch, with a mouse ---
let plot = await graph(page);
await page.drag(plot.left + plot.width * 0.4, plot.left + plot.width * 0.6, plot.y);
const first = await bar(page);
ok(asked(first, 'from') !== null && asked(first, 'to') !== null, 'a stretch dragged out is in the address by both its ends', first.query);
ok(near(span(first) / HOUR / 24, 8.3, 0.6), 'a fifth of six weeks is about eight days', span(first) / HOUR / 24);
equal([first.track, first.zoomOut], ['Static', true], 'the bar holds a moment, and offers the way back');
ok(first.shown.filter((each) => each.indexOf('shift-btn') === 0).length === 2, 'and has an arrow at each end', first.shown);
ok(first.deploys > 0 && first.deploys < whole.deploys, 'only the deploys in the stretch are marked', { before: whole.deploys, now: first.deploys });
ok(near(first.cursor, 1, 0.01), 'the moment, which was now, goes to the nearer end', first.cursor);
ok(near(first.graph[0], first.travel[0]) && near(first.graph[1], first.travel[1]), 'the graph still runs as far as the thumb can go', { graph: first.graph, travel: first.travel });
equal([first.clashes, first.overlaps, first.outside], [0, 0, 0], 'nothing on the bar lies over anything else');
figure('eight days marked out: ' + first.marks.join(' / '));

// A tap inside the window moves the moment, as it does on the whole.
plot = await graph(page);
await page.click(plot.left + plot.width * 0.25, plot.y);
const tapped = await bar(page);
ok(near(tapped.cursor, 0.25, 0.04), 'a tap in the window moves the moment there', tapped.cursor);
equal([asked(tapped, 'from'), asked(tapped, 'to')], [asked(first, 'from'), asked(first, 'to')], 'and leaves the window where it is');

// A stretch of the window, marked out in its turn.
await page.drag(plot.left + plot.width * 0.5, plot.left + plot.width * 0.55, plot.y);
const second = await bar(page);
ok(span(second) < span(first) / 10, 'a stretch of the window narrows it again', span(second) / HOUR);
ok(near(second.cursor, 0, 0.01), 'the moment, now before it, goes to its start', second.cursor);
equal([second.clashes, second.overlaps, second.outside], [0, 0, 0], 'and the bar still fits');
figure('ten hours of that: ' + second.marks.join(' / '));

// --- The arrows ---
await page.press('.shift-btn.is-earlier');
const earlier = await bar(page);
ok(near(Date.parse(asked(second, 'to')) - Date.parse(asked(earlier, 'to')), span(second) / 2, 2000), 'the arrow at its start moves it earlier by half its length', asked(earlier, 'to'));
ok(near(span(earlier), span(second), 2000), 'and keeps its length');
await page.press('.shift-btn.is-later');
const returned = await bar(page);
ok(sameWindow(returned, second), 'the arrow at its end moves it back', returned.query);

// --- Both scales, inside a window ---
await page.press('.scale-flip');
const log = await bar(page);
ok(asked(log, 'scale') === 'log' && sameWindow(log, returned), 'the other scale is chosen with the window left as it is', log.query);
equal([log.clashes, log.overlaps, log.outside], [0, 0, 0], 'and fits');
await page.press('.scale-flip');

// --- Stepping out of it ---
for (let steps = 0; steps < 8; steps++) await page.press('.step-pick button[aria-label="Previous change"]', 250);
const carried = await bar(page);
ok(Date.parse(asked(carried, 'to')) < Date.parse(asked(second, 'to')), 'stepping back past the window\'s start takes the window with the moment', carried.query);
ok(near(span(carried), span(second), 2000), 'as long as it was');
ok(carried.cursor >= 0 && carried.cursor <= 1, 'with the moment inside it', carried.cursor);

// --- Naming its ends ---
await page.setValue('.time-ends .time-end input', 0, '2026-12-01T00:00');
await page.setValue('.time-ends .time-end input', 1, '2026-12-03T00:00');
const named = await bar(page);
equal([asked(named, 'from'), asked(named, 'to')], ['2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z'], 'each end named by its date and time is that end');
equal(named.ends, ['2026-12-01T00:00', '2026-12-03T00:00'], 'and the bar says both back');

// --- Back to now, and to the whole of history ---
await page.press('.track-btn');
const following = await bar(page);
equal([following.track, following.asOf, asked(following, 'from'), asked(following, 'span')], ['Tracking', 'now', null, String(span(named) / 1000)], 'tracking moves the window to end at now, as long as it was, and it follows now');
await page.press('.time-rail > .zoom-out');
const out = await bar(page);
equal([asked(out, 'from'), asked(out, 'to'), asked(out, 'span'), out.zoomOut], [null, null, null, false], 'the way back leaves no window, and is gone');
equal(out.deploys, whole.deploys, 'the whole of history is drawn again');

// A stretch marked right up to the right-hand edge, by a reader following
// now, goes on following now.
plot = await graph(page);
await page.drag(plot.left + plot.width * 0.9, plot.left + plot.width + 30, plot.y);
const edge = await bar(page);
ok(asked(edge, 'span') !== null && edge.track === 'Tracking', 'a stretch marked up to now, while following now, follows now', edge.query);

// --- A link ---
await page.fresh(SHOP + '&from=2026-12-20T00:00:00Z&to=2026-12-21T00:00:00Z');
const linked = await bar(page);
equal([linked.track, linked.zoomOut, linked.ends], ['Static', true, ['2026-12-20T00:00', '2026-12-21T00:00']], 'a link to a window opens on it, held at its end');
ok(near(linked.cursor, 1, 0.01), 'with the moment at its end', linked.cursor);

// --- With a finger ---
await page.size(SIZES.phone);
await page.fresh(SHOP);
plot = await graph(page);
await page.swipe(plot.left + plot.width * 0.3, plot.y, plot.left + plot.width * 0.55, plot.y);
const fingered = await bar(page);
ok(asked(fingered, 'from') !== null && fingered.zoomOut, 'phone: a finger moved sideways on the graph marks out a stretch', fingered.query);
equal([fingered.clashes, fingered.overlaps, fingered.outside, fingered.lines], [0, 0, 0, 1], 'phone: the bar fits with a window on it');
ok(near(fingered.graph[0], fingered.travel[0]) && near(fingered.graph[1], fingered.travel[1]), 'phone: the graph and the slider give up the same room for the arrows', { graph: fingered.graph, travel: fingered.travel });
plot = await graph(page);
await page.swipe(plot.left + plot.width * 0.5, plot.y, plot.left + plot.width * 0.5 + 1, plot.y - 70);
const scrolled = await bar(page);
equal([asked(scrolled, 'from'), asked(scrolled, 'to')], [asked(fingered, 'from'), asked(fingered, 'to')], 'phone: a finger moved up the graph marks out nothing');

finish(page);
await page.close();
