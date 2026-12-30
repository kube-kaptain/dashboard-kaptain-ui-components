// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The graphs of use: opened from a detail, they take the page's place over
// the time bar, a third of the height each, on the bar's own scale and
// window. A tap on one moves the moment in all of them, a drag marks out a
// window for all of them, and closing them leaves the detail as it was.

import { open } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, asked, bar, metrics, near, openDetail, openMetrics } from '../lib/page.mjs';

const page = await open(SIZES.desktop);

// --- A wide screen ---
await page.fresh(SHOP);
ok(await openDetail(page), 'desktop: a cell opens its detail');
ok((await page.where('.stage .detail-metrics')) !== null, 'desktop: the detail of a workload offers its metrics');
await page.press('.stage .detail-metrics', 1200);
let view = await metrics(page);
ok(view !== null && view.pageHidden, 'desktop: the graphs take the page\'s place', view && view.head);
const time = await bar(page);
equal([view.box[0], view.box[2]], [0, SIZES.desktop.width], 'desktop: across the whole screen');
ok(near(view.box[3], SIZES.desktop.height - time.high, 2), 'desktop: down to the time bar, which stays', { viewBottom: view.box[3], barHigh: time.high });
equal(view.graphs.map((each) => each.name).slice(0, 3), ['CPU', 'MEMORY', 'STORAGE'], 'desktop: CPU, memory and storage, top to bottom');
const heights = view.graphs.slice(0, 2).map((each) => each.plot[3] - each.plot[1]);
ok(heights[0] > 150 && near(heights[0], heights[1], 2), 'desktop: each with a share of all the height there is', heights);
ok(view.graphs.every((each) => each.runs > 0), 'desktop: each has readings drawn', view.graphs.map((each) => each.runs));
ok(/request .* limit /.test(view.graphs[0].says), 'desktop: and says what was asked for and what it was limited to', view.graphs[0].says);
ok(view.detail !== null && view.detail[1] >= view.box[3] - 2 && view.scrolls, 'desktop: the detail is under them, a scroll down', view.detail);
equal(view.zoomOut, false, 'desktop: with no window there is no way back to offer');
figure('desktop: each graph ' + heights[0] + ' high; ' + view.graphs[0].says);
await page.shot('desktop-metrics');

// A tap a third of the way along the memory graph.
const memory = view.graphs[1].plot;
await page.click(memory[0] + (memory[2] - memory[0]) * 0.33, (memory[1] + memory[3]) / 2);
view = await metrics(page);
ok(view.graphs.every((each) => near(each.cursor, 0.33, 0.01)), 'desktop: a tap on one graph moves the moment in all of them', view.graphs.map((each) => each.cursor));
const held = await bar(page);
ok(near(held.cursor, 0.33, 0.01) && held.track === 'Static', 'desktop: and on the time bar', held.cursor);

// A drag across the CPU graph.
const cpu = view.graphs[0].plot;
await page.drag(cpu[0] + (cpu[2] - cpu[0]) * 0.6, cpu[0] + (cpu[2] - cpu[0]) * 0.7, (cpu[1] + cpu[3]) / 2, 1500);
view = await metrics(page);
const zoomed = await bar(page);
ok(asked(zoomed, 'from') !== null && zoomed.zoomOut, 'desktop: a drag on a graph marks out a window for the bar', zoomed.query);
equal(view.zoomOut, true, 'desktop: and the way back is beside the X as well');
ok(view.graphs.every((each) => each.runs > 0), 'desktop: the graphs are of the window', view.graphs.map((each) => each.runs));
await page.press('.metrics-tools .zoom-out', 1500);
equal(asked(await bar(page), 'from'), null, 'desktop: which leaves no window');

// A pod of the workload, picked in the detail under the graphs.
if (await page.press('.metrics-detail button.line', 1500)) {
  view = await metrics(page);
  ok(view !== null && / POD/.test(view.head), 'desktop: a pod picked in the detail under them is graphed in the workload\'s place', view && view.head);
}

// Escape closes the graphs and leaves the detail.
await page.key('Escape', 27);
equal(await metrics(page), null, 'desktop: Escape closes the graphs');
ok((await page.where('.stage .detail')) !== null, 'desktop: and leaves the detail open');

// --- A phone ---
await page.size(SIZES.phone);
await page.fresh(SHOP);
ok(await openMetrics(page), 'phone: the graphs open from a detail');
view = await metrics(page);
const narrow = await bar(page);
ok(view.graphs.every((each) => near(each.plot[0], narrow.travel[0]) && near(each.plot[2], narrow.travel[1])), 'phone: each graph runs exactly as far as the slider\'s thumb can go', { plot: view.graphs[0].plot, travel: narrow.travel });
equal([view.detail, view.scrolls], [null, false], 'phone: the three fill the screen, with no detail and nothing to scroll');
const thirds = view.graphs.slice(0, 3).map((each) => each.plot[3] - each.plot[1]);
ok(thirds[0] > 100 && near(thirds[0], thirds[1], 2), 'phone: a third each', thirds);
figure('phone: each graph ' + thirds[0] + ' high; ' + view.graphs[0].says);
await page.shot('phone-metrics');
// With a window, the slider gives up room at each end for its arrows.
const plot = view.graphs[0].plot;
await page.swipe(plot[0] + (plot[2] - plot[0]) * 0.3, (plot[1] + plot[3]) / 2, plot[0] + (plot[2] - plot[0]) * 0.6, (plot[1] + plot[3]) / 2, 1500);
view = await metrics(page);
const windowed = await bar(page);
ok(asked(windowed, 'from') !== null, 'phone: a finger across a graph marks out a window', windowed.query);
ok(view.graphs.every((each) => near(each.plot[0], windowed.travel[0]) && near(each.plot[2], windowed.travel[1])), 'phone: and the graphs give up the same room as the slider does', { plot: view.graphs[0].plot, travel: windowed.travel });
await page.press('.metrics-head .x');
equal(await metrics(page), null, 'phone: the X closes the graphs');

// --- A phone on its side: too short for three, so they scroll ---
await page.size(SIZES.sideways);
await page.fresh(SHOP);
ok(await openMetrics(page), 'sideways: the graphs open from a detail');
view = await metrics(page);
ok(view.scrolls && view.graphs[0].plot[3] - view.graphs[0].plot[1] >= 80, 'sideways: each keeps a height worth reading, and the three scroll', view.graphs[0].plot);

finish(page);
await page.close();
