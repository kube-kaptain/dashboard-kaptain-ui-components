// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The parts that decide what is shown, without drawing anything.
//
// The fixtures are the full examples of spec-dashboard-kaptain-api, as JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, NetworkError, SignedOutError, createClient } from '../src/client';
import type { DashboardClient, Fetch } from '../src/client';
import {
  compareVersions,
  formatCpu,
  formatHours,
  formatMoment,
  formatMoments,
  formatSize,
  formatSpan,
  fromInputValue,
  minutesAhead,
  partsOf,
  setZone,
  timeSaid,
  toInputValue,
  zoneInForce,
  zoneSaid,
} from '../src/format';
import { cellParts, columnWidths, podSaid, podText, restartSaid, rowText, visibleRows } from '../src/rows';
import type { RowsView } from '../src/rows';
import { aggregate, buildTable, comparator, legendCounts, severity, stats, worstStatus } from '../src/table';
import type { DataCell } from '../src/table';
import { deployInShort, deploySaid, heightsOf, indexAt, joinTimelines, nearestPlace, scoreLevel, seriesOf, stepFrom, stepPath, stepsOf } from '../src/timegraph';
import {
  glidingAt,
  heldAt,
  hoursAtPlace,
  hoursAtValue,
  linearScale,
  logScale,
  marksFor,
  momentIn,
  pausedAt,
  placeAtHours,
  scaleFor,
  shifted,
  sliderMax,
  valueAtHours,
  windowOf,
  zoomAround,
  zoomTo,
} from '../src/timeline';
import type { Grid, HistoryDocument, Overview, Timeline, Use } from '../src/types';
import { failureHint, failureSaid, spanFor } from '../src/useDashboardData';
import { boundAt, boundsOf, hasAny, levelPath, linePath, mostOf, readingAt, runsOf, subjectKey, subjectOf } from '../src/usegraph';
import { daysOver, readHistory } from '../src/useTimeline';
import { againAfter } from '../src/useUse';
import { viewFromQuery, viewOfZoom, viewToQuery, zoomOfView, DEFAULT_VIEW } from '../src/view';
import { toYaml } from '../src/yaml';
import gridJson from './fixtures/grid-full.json';
import historyJson from './fixtures/history-full.json';
import overviewJson from './fixtures/overview-full.json';
import timelineJson from './fixtures/timeline-full.json';
import useJson from './fixtures/use-full.json';

const grid = gridJson as unknown as Grid;
const overview = overviewJson as unknown as Overview;
const timeline = timelineJson as unknown as Timeline;

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const VIEW: RowsView = {
  mode: 'expanded',
  sortKey: 'score',
  sortDir: 1,
  filter: '',
  openWorkloads: {},
  opened: {},
  collapsed: {},
};

test('a grid becomes rows with one cell for each column', () => {
  const table = buildTable(grid, overview.statuses);
  assert.deepEqual(table.columns.map((column) => column.label), ['Dev', 'Test', 'Prod']);
  assert.equal(table.groups.length, 2);
  table.groups.forEach((group) => {
    assert.equal(group.product.cells.length, 3);
    group.workloads.forEach((row) => assert.equal(row.cells.length, 3));
  });
  const orphans = table.groups.filter((group) => group.orphan)[0];
  assert.deepEqual(orphans.product.cells.map((cell) => cell.state), ['data', 'undeclared', 'undeclared']);
});

test('an out-of-date column has no cells, whatever the answer holds for it', () => {
  const stale = copy(grid);
  stale.columns[1].state = 'out-of-date';
  const table = buildTable(stale, overview.statuses);
  table.groups.forEach((group) => {
    assert.equal(group.product.cells[1].state, 'out-of-date');
    group.workloads.forEach((row) => assert.equal(row.cells[1].state, 'out-of-date'));
  });
});

test('a column that has never reported has no cells either', () => {
  const silent = copy(grid);
  silent.columns[2].state = 'no-data';
  const table = buildTable(silent, overview.statuses);
  table.groups.forEach((group) => assert.equal(group.product.cells[2].state, 'silent'));
  assert.equal(legendCounts(table).silent, 3);
  assert.equal(rowText(table.groups[1].product).indexOf('no data'), -1, 'and the filter finds no row by it');
});

test('orphans lead whatever the sort, then worst first', () => {
  const table = buildTable(grid, overview.statuses);
  const names = visibleRows(table, VIEW).map((entry) => entry.row.name);
  assert.deepEqual(names, ['orphans', 'debug-shell', 'shop', 'shop-web', 'shop-report']);
  const byName = visibleRows(table, { ...VIEW, sortKey: 'name', sortDir: -1 }).map((entry) => entry.row.name);
  assert.deepEqual(byName, ['orphans', 'debug-shell', 'shop', 'shop-web', 'shop-report']);
  const flat = visibleRows(table, { ...VIEW, mode: 'workloads', sortKey: 'name' }).map((entry) => entry.row.name);
  assert.deepEqual(flat, ['debug-shell', 'shop-report', 'shop-web']);
});

test('products mode shows units closed until opened by hand', () => {
  const table = buildTable(grid, overview.statuses);
  const closed = visibleRows(table, { ...VIEW, mode: 'products' });
  assert.deepEqual(closed.map((entry) => entry.row.name), ['orphans', 'shop']);
  const opened = visibleRows(table, { ...VIEW, mode: 'products', opened: { 'shop-product': true } });
  assert.deepEqual(opened.map((entry) => entry.row.name), ['orphans', 'shop', 'shop-web', 'shop-report']);
});

test('the filter finds rows by anything they show, and pods by name', () => {
  const table = buildTable(grid, overview.statuses);
  const byKind = visibleRows(table, { ...VIEW, filter: 'cronjob' }).map((entry) => entry.row.name);
  assert.deepEqual(byKind, ['shop', 'shop-report']);
  const byStatus = visibleRows(table, { ...VIEW, filter: 'upgrade' }).map((entry) => entry.row.name);
  assert.ok(byStatus.indexOf('shop-web') >= 0);

  const web = table.groups[1].workloads[0];
  const pod = (web.cells[1] as DataCell).pods[0];
  const byPod = visibleRows(table, { ...VIEW, filter: pod.name });
  const found = byPod.filter((entry) => entry.row.name === 'shop-web')[0];
  assert.ok(found, 'the workload the pod belongs to shows');
  assert.equal(found.open, true);
  assert.equal(found.podNeedle, pod.name.toLowerCase());
});

test('a cell prints a version and a note that fits its state', () => {
  const table = buildTable(grid, overview.statuses);
  const product = table.groups[1].product;
  const web = table.groups[1].workloads[0];
  const report = table.groups[1].workloads[1];
  const orphan = table.groups[0].workloads[0];
  assert.match(cellParts(product, product.cells[0] as DataCell).sub, /^\d+\/\d+$/);
  assert.equal(cellParts(web, web.cells[0] as DataCell).text, '2.3.1');
  assert.match(cellParts(report, report.cells[0] as DataCell).sub, /^\d+\/\d+$/);
  assert.equal(cellParts(orphan, orphan.cells[0] as DataCell).text, 'Unknown');
  assert.ok(rowText(web).indexOf('2.3.0') >= 0);
  // A pod with no version says it is the version that is not known, so it
  // is not read as the pod's state.
  const pod = (web.cells[1] as DataCell).pods[0];
  const bare = { ...pod };
  delete bare.version;
  assert.ok(podText(bare, table.at).indexOf('version unknown') >= 0);
  assert.equal(podText({ ...pod, version: '2.3.1' }, table.at).indexOf('version unknown'), -1);
});

test('severity follows the bands of the rule in use', () => {
  const table = buildTable(grid, overview.statuses);
  assert.ok(severity(table, 'down') > severity(table, 'unsettled'));
  assert.ok(severity(table, 'unsettled') > severity(table, 'environment-skipped'));
  assert.ok(severity(table, 'orphan') > severity(table, 'missing'));
  assert.equal(severity(table, 'healthy') < severity(table, 'upgrade-available'), true);
  assert.equal(worstStatus(table), 'orphan');

  const other = copy(grid);
  other.strategy.bands = [
    { id: 'changed', weight: 10 },
    { id: 'dodgy', weight: 100 },
    { id: 'out-of-sequence', weight: 1000 },
    { id: 'broken', weight: 10000 },
  ];
  const swapped = buildTable(other, overview.statuses);
  assert.ok(severity(swapped, 'environment-skipped') > severity(swapped, 'unsettled'));
});

test('sorting by an environment puts its worst cells first', () => {
  const table = buildTable(grid, overview.statuses);
  const rows = table.groups[1].workloads.slice().sort(comparator(table, 'env:run-shop-prod', 1));
  assert.equal(rows[0].name, 'shop-web');
  const reversed = table.groups[1].workloads.slice().sort(comparator(table, 'env:run-shop-prod', -1));
  assert.equal(reversed[0].name, 'shop-report');
});

test('counts and sums are made from what the grid holds', () => {
  const table = buildTable(grid, overview.statuses);
  const counted = stats(table);
  assert.equal(counted.products, 1);
  assert.equal(counted.workloads, 2);
  assert.equal(counted.orphans, 1);
  assert.ok(counted.wanting >= 2);
  const web = table.groups[1].workloads[0];
  const pods = (web.cells[1] as DataCell).pods;
  const summary = aggregate(pods, table.at);
  assert.equal(summary.pods, pods.length);
  // Both pods say what they have on disk, and neither claims a volume.
  assert.equal(summary.disk.use, 31457280 + 5242880);
  assert.equal(summary.disk.volumeUse, null);
  // No pod said: the sum is not nought, it is not known.
  const dev = aggregate((web.cells[0] as DataCell).pods, table.at);
  assert.equal(dev.disk.use, null);
  assert.ok(summary.cpu.request > 0);
});

test('widths: dragged ones are kept, the rest fit', () => {
  const table = buildTable(grid, overview.statuses);
  const rows = visibleRows(table, VIEW);
  const widths = columnWidths(table, rows, 'expanded', { 'env:run-shop-test': 333 }, 1400);
  assert.deepEqual(widths.map((column) => column.key), ['name', 'kind', 'score', 'env:run-shop-dev', 'env:run-shop-test', 'env:run-shop-prod']);
  assert.equal(widths[4].width, 333);
  assert.ok(widths[3].width >= 150 && widths[3].width <= 250);
});

test('amounts and times read well', () => {
  assert.equal(formatCpu(250), '250m');
  assert.equal(formatCpu(1500), '1.5 cores');
  assert.equal(formatCpu(0), 'none');
  assert.equal(formatSize(256 * 1024 * 1024), '256Mi');
  assert.equal(formatSize(3 * 1024 * 1024 * 1024), '3Gi');
  assert.equal(formatHours(0.5), '30m');
  assert.equal(formatHours(50), '2d 2h');
  assert.equal(timeSaid(0), 'now');
  assert.equal(timeSaid(1), '1 hour ago');
  assert.equal(timeSaid(200), '1 week 1 day ago');
  assert.ok(compareVersions('1.10.0', '1.9.3') > 0);
  assert.equal(compareVersions('2.0', '2.0.0'), 0);
  assert.equal(formatSpan(8), '8s');
  assert.equal(formatSpan(59 * 60 + 59), '59m');
  assert.equal(formatSpan(4 * 3600 + 12 * 60 + 15), '4h 12m');
  assert.equal(formatSpan(50 * 3600), '2d 2h');
  assert.equal(formatMoment('2026-01-25T13:45:09Z'), '25th Jan 2026, 13:45 UTC');
  assert.equal(formatMoment('2026-12-01T00:05:00Z'), '1st Dec 2026, 00:05 UTC');
  assert.equal(formatMoment('2026-03-22T09:00:00+02:00'), '22nd Mar 2026, 07:00 UTC');
  assert.equal(formatMoment('2026-03-13T09:00:00Z'), '13th Mar 2026, 09:00 UTC');
  assert.equal(formatMoment(undefined), null);
  // Two moments are written to the minute where that tells them apart, and
  // to the second where they fall in the same minute.
  assert.deepEqual(formatMoments('2026-12-20T14:31:07Z', '2026-12-21T11:02:40Z'), [
    '20th Dec 2026, 14:31 UTC',
    '21st Dec 2026, 11:02 UTC',
  ]);
  assert.deepEqual(formatMoments('2026-12-10T09:31:00Z', '2026-12-10T09:31:30Z'), [
    '10th Dec 2026, 09:31:00 UTC',
    '10th Dec 2026, 09:31:30 UTC',
  ]);
});

test('a last restart says what is known of it, and no more', () => {
  assert.equal(
    restartSaid({
      container: 'shop-web',
      reason: 'OOMKilled',
      exitCode: 137,
      startedAt: '2026-01-25T09:33:00Z',
      finishedAt: '2026-01-25T13:45:00Z',
    }),
    'OOMKilled, exit 137, at 25th Jan 2026, 13:45 UTC, after running 4h 12m, having started at 25th Jan 2026, 09:33 UTC.',
  );
  assert.equal(
    restartSaid({ container: 'shop-web', reason: 'Error', exitCode: 1, signal: 9, finishedAt: '2026-01-25T13:45:00Z' }),
    'Error, exit 1, signal 9, at 25th Jan 2026, 13:45 UTC.',
  );
  // One the cluster lost track of gives only how it ended.
  assert.equal(restartSaid({ container: 'lost', exitCode: 137 }), 'Exit 137.');
});

test('a pod says how it stands', () => {
  const at = new Date('2026-12-10T12:00:00Z');
  const base = { name: 'p', phase: 'Running' as const, ready: true, restarts: 0, startedAt: '2026-12-10T09:00:00Z' };
  assert.equal(podSaid({ ...base, status: 'healthy' }, at), 'up 3h');
  assert.equal(podSaid({ ...base, status: 'unsettled', restarts: 2 }, at), '2 restarts');
  assert.equal(podSaid({ ...base, status: 'stopping', terminating: true }, at), 'stopping');
  assert.equal(podSaid({ ...base, status: 'down', ready: false, reason: 'CrashLoopBackOff' }, at), 'crash loop');
  assert.equal(
    podSaid({ ...base, status: 'healthy', phase: 'Succeeded', ready: false, job: 'j', finishedAt: '2026-12-10T10:00:00Z' }, at),
    'completed 2h ago',
  );
});

test('the time bar maps places to moments and back', () => {
  assert.deepEqual(marksFor(0).map((mark) => mark.label), ['now']);
  const short = marksFor(3);
  assert.deepEqual(short.map((mark) => mark.label), ['now', '1 hour ago', 'start']);
  // Each has a form of a few letters, for a bar with no room for the words.
  assert.deepEqual(marksFor(2160).map((mark) => mark.short), ['now', '1h', '6h', '1d', '3d', '1w', '2w', '3w', '6w', '3mo']);
  const scale = logScale(504);
  const marks = scale.marks;
  assert.equal(scale.kind, 'log');
  assert.equal(marks[marks.length - 1].label, '3 weeks ago');
  const max = scale.max;
  assert.equal(max, sliderMax(marks));
  assert.equal(hoursAtValue(scale, max), 0);
  assert.equal(hoursAtValue(scale, 0), 504);
  [0, 1, 3.5, 24, 100, 504].forEach((hours) => {
    const back = hoursAtValue(scale, valueAtHours(scale, hours));
    assert.ok(Math.abs(back - hours) <= Math.max(0.1, hours * 0.05), hours + ' came back as ' + back);
  });
  // The same scale as a part of the bar's length, for what is drawn over it:
  // now at its right-hand end, the far end at its left, each mark evenly
  // spaced, and a moment in between where the slider would put it.
  assert.equal(placeAtHours(scale, 0), 1);
  assert.equal(placeAtHours(scale, 504), 0);
  assert.equal(placeAtHours(scale, 9999), 0, 'before history starts is the far end');
  marks.forEach((mark, index) => {
    assert.ok(Math.abs(mark.place - (1 - index / (marks.length - 1))) < 1e-9, 'the marks are evenly spaced along the bar');
    assert.ok(Math.abs(placeAtHours(scale, mark.hoursAgo) - mark.place) < 1e-9);
  });
  [0.5, 3.5, 24, 100, 400].forEach((hours) => {
    assert.ok(Math.abs(placeAtHours(scale, hours) * max - valueAtHours(scale, hours)) <= 0.5, 'the slider is at the same place, to its nearest unit');
    assert.ok(Math.abs(hoursAtPlace(scale, placeAtHours(scale, hours)) - hours) < 1e-6);
  });
  // Recent time is stretched: the last hour has as much of the bar as the
  // week between two and three weeks back.
  assert.ok(Math.abs(placeAtHours(scale, 0) - placeAtHours(scale, 1) - (placeAtHours(scale, 336) - placeAtHours(scale, 504))) < 1e-9);
  assert.equal(scaleFor('log', 504, 0).kind, 'log');
});

test('the linear scale gives every hour the same width, and marks it in dates', () => {
  // Three weeks of history up to 09:30 on Thursday the 10th of December.
  const latest = Date.parse('2026-12-10T09:30:00Z');
  const scale = linearScale(504, latest);
  assert.equal(scale.kind, 'linear');
  assert.equal(scaleFor('linear', 504, latest).marks.length, scale.marks.length);
  // Any two stretches of the same length are the same width, wherever they fall.
  const width = (from: number, to: number) => placeAtHours(scale, from) - placeAtHours(scale, to);
  assert.ok(Math.abs(width(0, 1) - width(400, 401)) < 1e-9);
  assert.ok(Math.abs(width(0, 1) - 1 / 504) < 1e-9);
  assert.equal(placeAtHours(scale, 0), 1);
  assert.ok(Math.abs(placeAtHours(scale, 252) - 0.5) < 1e-9, 'half way back is half way along');
  assert.equal(placeAtHours(scale, 504), 0);
  assert.equal(placeAtHours(scale, 9999), 0);
  [0, 0.5, 3.5, 24, 100, 400, 504].forEach((hours) => {
    assert.ok(Math.abs(hoursAtPlace(scale, placeAtHours(scale, hours)) - hours) < 1e-6);
    // The slider is fine enough to come back within half an hour.
    assert.ok(Math.abs(hoursAtValue(scale, valueAtHours(scale, hours)) - hours) <= 0.5, hours + ' hours');
  });
  assert.equal(hoursAtValue(scale, scale.max), 0);
  assert.equal(hoursAtValue(scale, 0), 504);

  // Now first, the far end last, and between them midnights, UTC, a week
  // apart from a Monday, each where it falls and none crowding an end.
  const marks = scale.marks;
  assert.deepEqual(marks.map((mark) => mark.label), ['now', 'Mon 7 Dec', 'Mon 30 Nov', 'Mon 23 Nov', 'start']);
  assert.deepEqual(marks.map((mark) => mark.short), ['now', '7 Dec', '30 Nov', '23 Nov', 'start']);
  assert.equal(marks[1].hoursAgo, 81.5, 'midnight on the 7th is three days, nine and a half hours back');
  marks.forEach((mark) => assert.ok(Math.abs(mark.place - (1 - mark.hoursAgo / 504)) < 1e-9, mark.label + ' is where its moment falls'));

  // A short history is marked in hours of the day.
  const day = linearScale(6, latest);
  assert.deepEqual(day.marks.map((mark) => mark.short), ['now', '09:00', '08:00', '07:00', '06:00', '05:00', '04:00', 'start']);
  assert.equal(day.marks[1].label, '10 Dec 09:00');
  // A mark that would sit under an end's own is left out: 16:00 here is a
  // minute before now.
  assert.deepEqual(linearScale(6, Date.parse('2026-12-10T16:01:00Z')).marks.map((mark) => mark.short), ['now', '15:00', '14:00', '13:00', '12:00', '11:00', 'start']);
  // With no history there is only now.
  assert.deepEqual(linearScale(0, latest).marks.map((mark) => mark.label), ['now']);
  assert.equal(hoursAtValue(linearScale(0, latest), 5), 0);
});

test('a window of history has a scale of its own, exact at both ends', () => {
  // Thirty hours that ended at 09:30 on the 10th, looked at some days later.
  const end = Date.parse('2026-12-10T09:30:00Z');
  const past = { now: false, whole: false };

  // Linear: both ends say when they are, and the marks between are dates
  // as ever. Under two days long, the short forms are times of day.
  const linear = scaleFor('linear', 30, end, past);
  assert.equal(linear.marks[0].label, '10 Dec 09:30');
  assert.equal(linear.marks[0].short, '09:30');
  assert.equal(linear.marks[linear.marks.length - 1].label, '9 Dec 03:30');
  assert.equal(linear.marks[linear.marks.length - 1].hoursAgo, 30);
  // An end that says when it is takes more room than "now" or "start" do,
  // so the dates nearest each end (06:00 on both days) are left out.
  assert.deepEqual(linear.marks.slice(1, -1).map((mark) => mark.label), ['10 Dec 00:00', '9 Dec 18:00', '9 Dec 12:00']);
  assert.ok(Math.abs(placeAtHours(linear, 15) - 0.5) < 1e-9);

  // Logarithmic: the far end is the window's own, wherever the usual marks
  // fall, and since "an hour ago" would not be true of the past, each mark
  // says when it is. A usual mark too near the far end is left out.
  const log = scaleFor('log', 30, end, past);
  assert.deepEqual(log.marks.map((mark) => mark.hoursAgo), [0, 1, 6, 24, 30]);
  assert.deepEqual(log.marks.map((mark) => mark.label), ['10 Dec 09:30', '10 Dec 08:30', '10 Dec 03:30', '9 Dec 09:30', '9 Dec 03:30']);
  // In short, the marks between say how far before the window's end they are.
  assert.deepEqual(log.marks.map((mark) => mark.short), ['09:30', '-1h', '-6h', '-1d', '03:30']);
  assert.deepEqual(marksFor(28, true).map((mark) => mark.hoursAgo), [0, 1, 6, 28], 'a day back is too near the end of twenty-eight hours');
  assert.equal(hoursAtValue(log, 0), 30, 'the slider reaches the very start of the window');
  // The whole of history is not held to that: three weeks and a day is a
  // bar of three weeks.
  assert.deepEqual(marksFor(528).map((mark) => mark.hoursAgo).slice(-2), [336, 504]);

  // A window that ends at now and follows it: "now" and "an hour ago" are
  // true of it, and only its far end is a date.
  const following = scaleFor('log', 30, end, { now: true, whole: false });
  assert.deepEqual(following.marks.map((mark) => mark.label), ['now', '1 hour ago', '6 hours ago', '1 day ago', '9 Dec 03:30']);
  // Longer than two days, the short forms are dates.
  assert.equal(scaleFor('linear', 100, end, past).marks[0].short, '10 Dec');
  // The whole of history up to now is said as before.
  assert.deepEqual(scaleFor('linear', 30, end).marks.map((mark) => mark.label).filter((label) => label === 'now' || label === 'start'), ['now', 'start']);

  // A short window is marked in minutes.
  const short = scaleFor('linear', 0.5, end, past);
  assert.deepEqual(short.marks.map((mark) => mark.short), ['09:30', '09:25', '09:20', '09:15', '09:10', '09:05', '09:00']);
});

test('a stretch marked out becomes the window, and the moment shown stays inside it', () => {
  const now = Date.parse('2026-12-10T09:30:00Z');
  const hour = 3600000;
  // No window: the whole of history, up to now.
  assert.deepEqual(windowOf(null, now - 500 * hour, now), { startMs: now - 500 * hour, endMs: now });
  // Marked from thirty hours back to six, in either order: it ends there.
  const fixed = zoomTo(now - 30 * hour, now - 6 * hour, now, true);
  assert.deepEqual(fixed, { spanMs: 24 * hour, endMs: now - 6 * hour });
  assert.deepEqual(zoomTo(now - 6 * hour, now - 30 * hour, now, false), fixed);
  assert.deepEqual(windowOf(fixed, 0, now), { startMs: now - 30 * hour, endMs: now - 6 * hour });
  // And stays there as now moves on.
  assert.deepEqual(windowOf(fixed, 0, now + hour), { startMs: now - 30 * hour, endMs: now - 6 * hour });

  // Marked right up to now by a reader following now: it goes on following.
  const following = zoomTo(now - 6 * hour, now, now, true);
  assert.deepEqual(following, { spanMs: 6 * hour, endMs: null });
  assert.deepEqual(windowOf(following, 0, now + hour), { startMs: now - 5 * hour, endMs: now + hour });
  // By one holding a moment, it ends where now was.
  assert.deepEqual(zoomTo(now - 6 * hour, now, now, false), { spanMs: 6 * hour, endMs: now });
  // Nothing is marked past now, and no window is shorter than a minute.
  assert.deepEqual(zoomTo(now - hour, now + hour, now, false), { spanMs: hour, endMs: now });
  assert.equal(zoomTo(now - 2 * hour, now - 2 * hour + 5000, now, false).spanMs, 60000);

  // A moment inside stays, and one outside goes to the nearer end.
  assert.equal(momentIn(now - 10 * hour, now - 30 * hour, now - 6 * hour), now - 10 * hour);
  assert.equal(momentIn(now, now - 30 * hour, now - 6 * hour), now - 6 * hour);
  assert.equal(momentIn(now - 40 * hour, now - 30 * hour, now - 6 * hour), now - 30 * hour);

  // A link says a window that stays by both its ends, and one that follows
  // now by its length in seconds.
  assert.deepEqual(viewOfZoom(fixed), { from: '2026-12-09T03:30:00Z', to: '2026-12-10T03:30:00Z', span: null });
  assert.deepEqual(viewOfZoom(following), { from: null, to: null, span: 21600 });
  assert.deepEqual(viewOfZoom(null), { from: null, to: null, span: null });
  assert.deepEqual(zoomOfView(viewOfZoom(fixed)), fixed);
  assert.deepEqual(zoomOfView(viewOfZoom(following)), following);
  assert.equal(zoomOfView({ from: null, to: null, span: null }), null);
  assert.equal(zoomOfView({ from: '2026-12-10T03:30:00Z', to: '2026-12-09T03:30:00Z', span: null }), null, 'ends the wrong way round are no window');
  assert.equal(zoomOfView({ from: '2026-12-09T03:30:00Z', to: null, span: null }), null, 'one end is no window');
  assert.equal(viewToQuery({ ...DEFAULT_VIEW, ...viewOfZoom(fixed) }), 'from=2026-12-09T03%3A30%3A00Z&to=2026-12-10T03%3A30%3A00Z');
  assert.equal(viewToQuery({ ...DEFAULT_VIEW, ...viewOfZoom(following) }), 'span=21600');
  assert.deepEqual(viewFromQuery('from=2026-12-09T03%3A30%3A00Z&to=2026-12-10T03%3A30%3A00Z'), { from: '2026-12-09T03:30:00Z', to: '2026-12-10T03:30:00Z' });
  assert.deepEqual(viewFromQuery('span=21600'), { span: 21600 });
  assert.deepEqual(viewFromQuery('span=soon&from=whenever&to=never'), {});
});

test('a window is moved along, and goes with the moment when it is stepped out of it', () => {
  const now = Date.parse('2026-12-10T09:30:00Z');
  const hour = 3600000;
  const earliest = now - 500 * hour;
  // A day that ended six hours back: half a day earlier, and half a day later.
  const day = { spanMs: 24 * hour, endMs: now - 6 * hour };
  assert.deepEqual(shifted(day, -1, earliest, now), { spanMs: 24 * hour, endMs: now - 18 * hour });
  // Later would be past now: it stops at now, and stays there.
  assert.deepEqual(shifted(day, 1, earliest, now), { spanMs: 24 * hour, endMs: now });
  // Nor does it start before history does.
  assert.deepEqual(shifted({ spanMs: 24 * hour, endMs: earliest + 30 * hour }, -1, earliest, now), { spanMs: 24 * hour, endMs: earliest + 24 * hour });
  // One that was following now is put where it is moved to.
  assert.deepEqual(shifted({ spanMs: 24 * hour, endMs: null }, -1, earliest, now), { spanMs: 24 * hour, endMs: now - 12 * hour });
  // A window longer than history is moved all the same, with nothing to hold it to.
  assert.deepEqual(shifted({ spanMs: 600 * hour, endMs: now - hour }, -1, earliest, now).endMs, now - 301 * hour);

  // A moment inside the window leaves it where it is. One outside takes
  // the window with it, to stand at its middle.
  assert.deepEqual(zoomAround(day, now - 10 * hour, earliest, now), day);
  assert.deepEqual(zoomAround(day, now - 100 * hour, earliest, now), { spanMs: 24 * hour, endMs: now - 88 * hour });
  assert.deepEqual(zoomAround(day, now - hour, earliest, now), { spanMs: 24 * hour, endMs: now }, 'as near its middle as now allows');
  assert.deepEqual(zoomAround({ spanMs: 24 * hour, endMs: null }, now - 2 * hour, earliest, now), { spanMs: 24 * hour, endMs: now }, 'one that followed now stops where it is');

  // The moments to step between: each change of what the graph draws, and
  // each deploy, oldest first.
  const steps = stepsOf(timeline);
  const at = (time: string) => Date.parse('2026-12-10T' + time + 'Z');
  assert.deepEqual(steps, [at('06:10:00'), at('07:42:02'), at('08:19:48'), at('08:26:48'), at('08:52:00'), at('09:14:00')]);
  assert.equal(stepFrom(steps, at('08:00:00'), -1), at('07:42:02'));
  assert.equal(stepFrom(steps, at('08:00:00'), 1), at('08:19:48'));
  // From a change itself, to the one before it and the one after.
  assert.equal(stepFrom(steps, at('08:19:48'), -1), at('07:42:02'));
  assert.equal(stepFrom(steps, at('08:19:48'), 1), at('08:26:48'));
  // And none past either end.
  assert.equal(stepFrom(steps, at('06:10:00'), -1), null);
  assert.equal(stepFrom(steps, at('09:30:00'), 1), null);
  assert.equal(stepFrom([], now, 1), null);
});

test('a time is written in the zone asked for', () => {
  const at = '2026-01-25T13:45:09Z';
  const ms = Date.parse(at);
  assert.equal(formatMoment(at, false, 'utc'), '25th Jan 2026, 13:45 UTC');
  assert.equal(zoneSaid(ms, 'utc'), 'UTC');
  assert.deepEqual(partsOf(ms, 'utc'), { year: 2026, month: 0, date: 25, day: 0, hours: 13, minutes: 45, seconds: 9 });
  assert.equal(toInputValue(ms, 'utc'), '2026-01-25T13:45');
  assert.equal(fromInputValue('2026-01-25T13:45', 'utc'), Date.parse('2026-01-25T13:45:00Z'));
  assert.equal(fromInputValue('', 'utc'), null);
  assert.equal(fromInputValue('next week', 'utc'), null);

  // The reader's own zone, whatever it is where this runs: the same moment,
  // said by that clock, and named by how far it is from UTC.
  const ahead = -new Date(ms).getTimezoneOffset();
  assert.equal(minutesAhead(ms, 'local'), ahead);
  assert.equal(partsOf(ms, 'local').hours, new Date(ms).getHours());
  assert.equal(fromInputValue(toInputValue(ms, 'local'), 'local'), Date.parse('2026-01-25T13:45:00Z'), 'out and back is the same minute');
  assert.ok(/^UTC[+-]\d+(:\d\d)?$/.test(zoneSaid(ms, 'local')), zoneSaid(ms, 'local'));
  assert.ok((formatMoment(at, false, 'local') || '').indexOf(zoneSaid(ms, 'local')) > 0);

  // With no zone asked for, it is the page's: UTC until the reader chooses.
  assert.equal(zoneInForce(), 'utc');
  assert.equal(formatMoment(at), '25th Jan 2026, 13:45 UTC');
  setZone('local');
  assert.equal(formatMoment(at), formatMoment(at, false, 'local'));
  setZone('utc');

  // The linear scale's dates are whole by the zone's clock: a day apart
  // either way, and at the same places when the zone is UTC.
  const end = Date.parse('2026-12-10T09:30:00Z');
  assert.deepEqual(linearScale(504, end, 'utc'), linearScale(504, end));
  const local = linearScale(100, end, 'local').marks.slice(1, -1);
  local.forEach((mark) => {
    const parts = partsOf(end - mark.hoursAgo * 3600000, 'local');
    assert.equal(parts.hours * 60 + parts.minutes, 0, mark.label + ' is a midnight by the local clock');
  });
});

test('a timeline becomes lines of steps, and answers join into one', () => {
  const series = seriesOf(timeline);
  assert.deepEqual(series.pods, [9, 10, 7, 10, 10, 11]);
  assert.deepEqual(series.score, [40, 10040, 10000, 10040, 12040, 12040]);
  assert.deepEqual(series.reporting, [3, 3, 2, 3, 3, 3]);

  // The point that holds at a moment is the last at or before it.
  const at = (text: string) => indexAt(series.times, Date.parse(text));
  assert.equal(at('2026-12-10T05:00:00Z'), 0, 'before them all is the first');
  assert.equal(at('2026-12-10T07:42:01Z'), 0);
  assert.equal(at('2026-12-10T07:42:02Z'), 1);
  assert.equal(at('2026-12-10T08:20:00Z'), 2);
  assert.equal(at('2026-12-11T00:00:00Z'), 5);

  // The least value is at the bottom of its strip and the most at the top.
  assert.deepEqual(heightsOf([7, 11, 9], 2, 22), [22, 2, 12]);
  assert.deepEqual(heightsOf([4, 4], 2, 22), [12, 12], 'one value throughout runs along the middle');
  assert.deepEqual(heightsOf([0, 0], 2, 22), [22, 22], 'unless it is nothing at all, which is the floor');
  // A score is drawn by its order of magnitude: each band a level.
  assert.equal(scoreLevel(0), 0);
  assert.ok(Math.abs(scoreLevel(10000) - scoreLevel(1000) - 1) < 0.001);
  assert.equal(stepPath([0, 250.126, 600], [10, 4, 8], 1000), 'M0 10H250.13V4H600V8H1000');

  // An answer that stops short, and the one that carries on from it. The
  // second opens with how things stood where the first stopped, which is
  // no step, and both hold the deploy that was under way between them.
  const first: Timeline = {
    ...timeline,
    to: '2026-12-10T08:00:00Z',
    next: '2026-12-10T08:00:00Z',
    points: timeline.points.slice(0, 2),
    deploys: [{ ...timeline.deploys[0], state: 'deploying' }],
  };
  const second: Timeline = {
    ...timeline,
    from: '2026-12-10T08:00:00Z',
    points: [{ ...timeline.points[1], at: '2026-12-10T08:00:00Z' }].concat(timeline.points.slice(2)),
  };
  const joined = joinTimelines(first, second);
  assert.equal(joined.from, timeline.from);
  assert.equal(joined.to, timeline.to);
  assert.equal(joined.next, undefined);
  assert.deepEqual(joined.points, timeline.points);
  assert.deepEqual(joined.deploys, timeline.deploys, 'a deploy in both is said once, as the later answer has it');

  assert.equal(deploySaid(timeline.deploys[0], 'Dev'), 'Dev deploy 1.8.0 to 1.8.1');
  assert.equal(deploySaid({ environment: 'run-shop-test', at: timeline.from, state: 'failed', version: { to: '2.0.0' } }, 'Test'), 'Test deploy to 2.0.0, failed');
  assert.equal(deploySaid({ environment: 'run-shop-test', at: timeline.from }, 'Test'), 'Test deploy');
  // In short, only the version deployed to: a name can be long.
  assert.equal(deployInShort(timeline.deploys[0], 'Dev'), 'Dev 1.8.1');
  assert.equal(deployInShort({ environment: 'run-shop-test', at: timeline.from, state: 'failed', version: { to: '2.0.0' } }, 'Test'), 'Test 2.0.0, failed');
  assert.equal(deployInShort({ environment: 'run-shop-test', at: timeline.from, version: { from: '1.9.0' } }, 'Test'), 'Test deploy');

  assert.equal(nearestPlace([0.1, 0.5, 0.52], 0.51, 0.02), 1);
  assert.equal(nearestPlace([0.1, 0.5], 0.3, 0.02), null);
});

test('the whole of history is read a day at a time, each past day under an address of its own', async () => {
  const now = Date.parse('2026-12-10T09:30:20Z');
  // From part way through a day: the rest of that day, each whole day, and
  // today so far, which has no end.
  assert.deepEqual(daysOver('2026-12-07T16:20:05Z', now), [
    { from: '2026-12-07T16:20:05Z', to: '2026-12-08T00:00:00Z' },
    { from: '2026-12-08T00:00:00Z', to: '2026-12-09T00:00:00Z' },
    { from: '2026-12-09T00:00:00Z', to: '2026-12-10T00:00:00Z' },
    { from: '2026-12-10T00:00:00Z', to: null },
  ]);
  // History that starts today, or at a midnight, or that cannot be read.
  assert.deepEqual(daysOver('2026-12-10T06:00:00Z', now), [{ from: '2026-12-10T06:00:00Z', to: null }]);
  assert.deepEqual(daysOver('2026-12-09T00:00:00Z', now), [
    { from: '2026-12-09T00:00:00Z', to: '2026-12-10T00:00:00Z' },
    { from: '2026-12-10T00:00:00Z', to: null },
  ]);
  assert.deepEqual(daysOver('whenever', now), [{ from: 'whenever', to: null }]);
  // The days are the same whenever it is asked, so a day read on one visit
  // is asked for under the same address on the next.
  assert.deepEqual(daysOver('2026-12-07T16:20:05Z', now + 3600000).slice(0, 3), daysOver('2026-12-07T16:20:05Z', now).slice(0, 3));

  // A stand-in api: one more pod each day, a deploy in the first, and the
  // second day too much for one answer.
  const point = (at: string, pods: number) => ({ ...timeline.points[0], at, pods });
  const asked: string[] = [];
  const client: DashboardClient = {
    ...createClient(''),
    pipelineTimeline: (pipeline, window) => {
      const said = pipeline + ' ' + window.from + ' ' + (window.to || 'now');
      asked.push(said);
      const day = Number(window.from.slice(8, 10));
      const part: Timeline = { ...timeline, from: window.from, to: window.to || '2026-12-10T09:30:20Z', points: [point(window.from, day)], deploys: [] };
      if (said === 'shop 2026-12-07T16:20:05Z 2026-12-08T00:00:00Z') part.deploys = [{ ...timeline.deploys[0], at: '2026-12-07T18:00:00Z', startedAt: '2026-12-07T18:00:00Z' }];
      if (said === 'shop 2026-12-08T00:00:00Z 2026-12-09T00:00:00Z') part.next = '2026-12-08T12:00:00Z';
      // The later half of that day begins as its earlier half ended.
      if (said === 'shop 2026-12-08T12:00:00Z 2026-12-09T00:00:00Z') part.points.push(point('2026-12-08T13:00:00Z', 80));
      return Promise.resolve(part);
    },
  };
  const whole = await readHistory(client, 'pipeline:shop', '2026-12-07T16:20:05Z', now, 'default');
  assert.deepEqual(asked.slice().sort(), [
    'shop 2026-12-07T16:20:05Z 2026-12-08T00:00:00Z',
    'shop 2026-12-08T00:00:00Z 2026-12-09T00:00:00Z',
    'shop 2026-12-08T12:00:00Z 2026-12-09T00:00:00Z',
    'shop 2026-12-09T00:00:00Z 2026-12-10T00:00:00Z',
    'shop 2026-12-10T00:00:00Z now',
  ]);
  assert.ok(whole);
  assert.equal(whole.from, '2026-12-07T16:20:05Z');
  assert.equal(whole.to, '2026-12-10T09:30:20Z');
  assert.equal(whole.next, undefined);
  // In order whatever order the days came back in, and with no step where a
  // day or an answer only began as the one before it ended.
  assert.deepEqual(
    whole.points.map((each) => each.at + ' ' + each.pods),
    ['2026-12-07T16:20:05Z 7', '2026-12-08T00:00:00Z 8', '2026-12-08T13:00:00Z 80', '2026-12-09T00:00:00Z 9', '2026-12-10T00:00:00Z 10'],
  );
  assert.equal(whole.deploys.length, 1);

  // A host's client with no timeline to give: nothing, and no more asked
  // than it takes to find that out.
  assert.equal(await readHistory({ ...client, pipelineTimeline: undefined }, 'pipeline:shop', '2026-12-07T16:20:05Z', now, null), null);
  // An api that fails part way: the failure is the caller's to hear of.
  const failing: DashboardClient = { ...client, pipelineTimeline: (_pipeline, window) => (window.to === null ? Promise.reject(new ApiError(503, 'down')) : client.pipelineTimeline!(_pipeline, window)) };
  await assert.rejects(readHistory(failing, 'pipeline:shop', '2026-12-07T16:20:05Z', now, null), ApiError);
});

test('how far history goes comes from an overview of now, or is asked for by itself', async () => {
  const said = historyJson as unknown as HistoryDocument;
  const asked: string[] = [];
  const answering: Fetch = (input) => {
    asked.push(input);
    return Promise.resolve({ ok: true, status: 200, type: 'basic', json: () => Promise.resolve(said) } as unknown as Response);
  };
  const client = createClient('', answering);

  // An overview of now says, and nothing more is asked.
  assert.deepEqual(await spanFor(client, overview), overview.history);
  assert.deepEqual(asked, []);

  // One of a past moment does not: the api is asked, and only the span kept.
  const past: Overview = { ...overview, at: '2026-12-01T00:00:00Z' };
  delete past.history;
  assert.deepEqual(await spanFor(client, past), { earliest: said.earliest, latest: said.latest });
  assert.deepEqual(asked, ['/api/v1/history']);

  // Nothing has reported yet: there is only now.
  const bare: Fetch = () =>
    Promise.resolve({ ok: true, status: 200, type: 'basic', json: () => Promise.resolve({ apiVersion: said.apiVersion, latest: said.latest }) } as unknown as Response);
  assert.deepEqual(await spanFor(createClient('', bare), past), { latest: said.latest });

  // An api from before history could be asked for, and a host's client
  // that cannot ask: nothing is heard, and nothing fails.
  const older: Fetch = () => Promise.resolve({ ok: false, status: 404, type: 'basic', text: () => Promise.resolve('') } as unknown as Response);
  assert.equal(await spanFor(createClient('', older), past), null);
  assert.equal(await spanFor({ ...client, history: undefined }, past), null);
});

test('use over time becomes lines that break where nothing was read, and steps for what was asked', () => {
  const use = useJson as unknown as Use;
  const at = (time: string) => Date.parse('2026-12-10T' + time + 'Z');

  // CPU was read from 08:30 to 08:55 and again from 09:20: two runs, with
  // nothing drawn across the gap.
  const cpu = runsOf(use, 'cpu');
  assert.deepEqual(cpu.map((run) => run.length), [6, 3]);
  assert.deepEqual(cpu[1][0], { ms: at('09:20:00'), average: 318, highest: 336 });
  // Disk has one span more with nothing: the line breaks either side of it.
  assert.deepEqual(runsOf(use, 'disk').map((run) => run.length), [6, 1, 1]);

  // The reading that held at a moment, and none in a gap.
  assert.deepEqual(readingAt(cpu, at('08:52:00'), use.periodSeconds), { ms: at('08:50:00'), average: 540, highest: 910 });
  assert.equal(readingAt(cpu, at('09:10:00'), use.periodSeconds), null);
  assert.equal(readingAt(cpu, at('08:00:00'), use.periodSeconds), null, 'long before any reading');
  // At the very start of a stretch the first reading is as near as any.
  assert.deepEqual(readingAt(cpu, at('08:27:00'), use.periodSeconds), cpu[0][0]);

  // Requests and limits step when the workload scales from two pods to one.
  const asked = boundsOf(use, 'cpu');
  assert.deepEqual(asked, [
    { ms: at('08:30:00'), request: 1000, limit: null },
    { ms: at('08:40:00'), request: 500, limit: null },
  ]);
  assert.deepEqual(boundAt(asked, at('08:35:00')), asked[0]);
  assert.deepEqual(boundAt(asked, at('09:00:00')), asked[1]);
  assert.equal(boundAt(asked, at('08:00:00')), null);
  assert.deepEqual(boundsOf(use, 'memory')[1], { ms: at('08:40:00'), request: 1073741824, limit: 1073741824 });
  // A volume has a size, which stands where a limit would. Ephemeral
  // storage here has neither a request nor a limit.
  assert.deepEqual(boundsOf(use, 'volume')[0], { ms: at('08:30:00'), request: null, limit: 21474836480 });
  assert.deepEqual(boundsOf(use, 'disk')[0], { ms: at('08:30:00'), request: null, limit: null });
  assert.ok(hasAny(use, 'disk') && hasAny(use, 'volume'));
  assert.ok(!hasAny({ ...use, samples: [], bounds: [{ at: use.from, pods: 1 }] }, 'cpu'));
  // A bound with no pods is the workload not being there: nothing holds.
  assert.deepEqual(boundsOf({ ...use, bounds: [{ at: use.from, pods: 0, cpu: { request: 5 } }] }, 'cpu'), [{ ms: at('08:30:00'), request: null, limit: null }]);

  // The graph is as tall as the most there is to fit in the stretch drawn:
  // the request of two pods, over the highest reading.
  assert.equal(mostOf(cpu, asked, at('08:30:00'), at('09:30:20')), 1000);
  // Looked at from 08:45, there is one pod's request and the burst over it.
  assert.equal(mostOf(cpu, asked, at('08:45:00'), at('09:30:20')), 910);
  assert.equal(mostOf([], [], 0, 1), 0);

  assert.equal(linePath([0, 10], [5, 6.004]), 'M0 5L10 6');
  assert.equal(linePath([3], [4]), 'M3 4h0.01', 'one reading by itself still shows');
  assert.equal(linePath([], []), '');
  // Flat, then straight up or down, and nothing where there is no figure.
  assert.equal(levelPath([0, 400], [10, 20], 1000), 'M0 10H400V20H1000');
  assert.equal(levelPath([0, 400], [null, 20], 1000), 'M400 20H1000');
  assert.equal(levelPath([0, 300, 600], [10, null, 30], 1000), 'M0 10H300M600 30H1000');
  assert.equal(levelPath([0], [null], 1000), '');

  // What is picked is what is graphed: a workload, or one pod of it. Not a product.
  const row = buildTable(grid, overview.statuses).groups[0].workloads[0];
  const picked = { level: 'workload' as const, unit: row.unitId, workload: row.id, environment: 'run-shop-test', pod: null };
  assert.deepEqual(subjectOf(picked, row), { environment: 'run-shop-test', kind: row.kind, name: row.name, pod: null });
  assert.equal(subjectOf({ ...picked, pod: 'web-0' }, row)!.pod, 'web-0');
  assert.equal(subjectOf({ ...picked, level: 'product', workload: null }, undefined), null);
  assert.equal(subjectOf(null, row), null);
  assert.notEqual(subjectKey(subjectOf(picked, row)!), subjectKey(subjectOf({ ...picked, pod: 'web-0' }, row)!));

  // A stretch that ends at now is read again once a span's worth of time
  // has gone by: each minute for an hour, and no oftener than hourly for weeks.
  assert.equal(againAfter(3600000), 60000);
  assert.equal(againAfter(2 * 86400000), 900000);
  assert.equal(againAfter(42 * 86400000), 3600000);
});

test('use is asked for of a pod or a workload, over a window', async () => {
  const asked: string[] = [];
  const answering: Fetch = (input) => {
    asked.push(input);
    return Promise.resolve({ ok: true, status: 200, type: 'basic', json: () => Promise.resolve(useJson) } as unknown as Response);
  };
  const client = createClient('', answering);
  await client.podUse!('run-shop-test', 'shop-web-0', { from: '2026-12-10T08:30:00Z', to: '2026-12-10T09:30:00Z' });
  // The rule the rows are scored under is nothing to what was used.
  await client.workloadUse!('run-shop-test', 'StatefulSet', 'shop-search', { from: '2026-12-10T08:30:00Z', strategy: 'default' });
  assert.deepEqual(asked, [
    '/api/v1/environments/run-shop-test/pods/shop-web-0/use?from=2026-12-10T08%3A30%3A00Z&to=2026-12-10T09%3A30%3A00Z',
    '/api/v1/environments/run-shop-test/workloads/StatefulSet/shop-search/use?from=2026-12-10T08%3A30%3A00Z',
  ]);
});

test('a timeline is asked for over a window, under a rule', async () => {
  const asked: string[] = [];
  const answering: Fetch = (input) => {
    asked.push(input);
    return Promise.resolve({ ok: true, status: 200, type: 'basic', json: () => Promise.resolve(timeline) } as unknown as Response);
  };
  const client = createClient('/proxy', answering);
  await client.pipelineTimeline!('shop', { from: '2026-12-10T06:00:00Z' });
  await client.environmentTimeline!('run-shop-dev', { from: '2026-12-10T06:00:00Z', to: '2026-12-10T09:00:00Z', strategy: 'default' });
  assert.deepEqual(asked, [
    '/proxy/api/v1/pipelines/shop/timeline?from=2026-12-10T06%3A00%3A00Z',
    '/proxy/api/v1/environments/run-shop-dev/timeline?from=2026-12-10T06%3A00%3A00Z&to=2026-12-10T09%3A00%3A00Z&strategy=default',
  ]);
});

test('the view follows now or holds a moment, and never neither', () => {
  const latest = Date.parse('2026-12-10T09:30:00Z');
  const hour = 3600000;
  // The bar put six hours back: that moment is held.
  assert.equal(heldAt(6, latest), latest - 6 * hour);
  // Put at now, it is this instant that is held, not now as it moves on.
  assert.equal(heldAt(0, latest), latest);
  assert.equal(heldAt(-1, latest), latest);
  // Gliding back, it shows the past until it arrives, and then holds nothing.
  assert.equal(glidingAt(2, latest), latest - 2 * hour);
  assert.equal(glidingAt(0, latest), null);
  // Paused by the button: now becomes this instant, and a held moment stays.
  assert.equal(pausedAt(null, latest), latest);
  assert.equal(pausedAt(latest - 6 * hour, latest), latest - 6 * hour);
});

test('a view survives a trip through a query string', () => {
  assert.equal(viewToQuery(DEFAULT_VIEW), '');
  const view = { ...DEFAULT_VIEW, at: '2026-12-10T09:30:00Z', strategy: 'out-of-sequence-higher', mode: 'workloads' as const, sortKey: 'env:run-shop-prod', sortDir: -1 as const, filter: 'shop web' };
  const back = viewFromQuery('?' + viewToQuery(view));
  assert.deepEqual({ ...DEFAULT_VIEW, ...back }, view);
  assert.deepEqual(viewFromQuery('view=nonsense&at=never'), {});
  // The time bar's scale is said only when it is not the usual one.
  assert.equal(DEFAULT_VIEW.scale, 'linear');
  assert.equal(viewToQuery({ ...DEFAULT_VIEW, scale: 'log' }), 'scale=log');
  assert.deepEqual(viewFromQuery('scale=linear'), { scale: 'linear' });
  assert.deepEqual(viewFromQuery('scale=log'), { scale: 'log' });
  assert.deepEqual(viewFromQuery('scale=sideways'), {});
});

test('the config is written as YAML a parser would read back the same', () => {
  const text = toYaml({ name: 'shop', on: 'yes', count: 3, empty: [], list: [{ id: 'a', tags: ['x', 'y'] }, 'plain'], note: 'a: b' });
  assert.equal(
    text,
    ['name: shop', '"on": "yes"', 'count: 3', 'empty: []', 'list:', '  - id: a', '    tags:', '      - x', '      - "y"', '  - plain', 'note: "a: b"', ''].join('\n'),
  );
});

test('a 401 and a redirect both say the reader is signed out', async () => {
  const asked: (string | undefined)[] = [];
  const answering = (response: object): Fetch => (_input, init) => {
    asked.push(init && init.redirect);
    return Promise.resolve(response as Response);
  };
  await assert.rejects(createClient('', answering({ ok: false, status: 401, type: 'basic' })).overview(), SignedOutError);
  // What a browser gives for a redirect it was told not to follow.
  await assert.rejects(createClient('', answering({ ok: false, status: 0, type: 'opaqueredirect' })).overview(), SignedOutError);
  // And what anything that is not a browser gives for the same.
  await assert.rejects(createClient('', answering({ ok: false, status: 302, type: 'basic' })).overview(), SignedOutError);
  assert.deepEqual(asked, ['manual', 'manual', 'manual'], 'every request is made so that a redirect is not followed');

  // Anything else that is not success is still the api's own failure.
  await assert.rejects(
    createClient('', answering({ ok: false, status: 503, type: 'basic', text: () => Promise.resolve('down') })).overview(),
    (error: unknown) => error instanceof ApiError && error.status === 503,
  );
  const read = await createClient('', answering({ ok: true, status: 200, type: 'basic', json: () => Promise.resolve(overview) })).overview();
  assert.equal(read.apiVersion, overview.apiVersion);
});

test('no answer from the network is said in words of its own', async () => {
  // What a browser's fetch does with no network: Chrome, Safari and Firefox
  // each word it differently, and all three give a TypeError.
  const unanswered: Fetch = () => Promise.reject(new TypeError('Failed to fetch'));
  await assert.rejects(createClient('', unanswered).overview(), NetworkError);
  // A request given up on purpose is not the network's failure.
  const givenUp: Fetch = () => Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  await assert.rejects(createClient('', givenUp).overview(), (error: unknown) => !(error instanceof NetworkError));

  const said = 'Network error when attempting to read from the API.';
  // Read again while the moment shown is now, at whatever rate is set.
  assert.equal(failureSaid(new NetworkError(), { at: null, pollSeconds: 15 }), said + ' Trying again every 15s.');
  assert.equal(failureSaid(new NetworkError(), { at: null, pollSeconds: 60 }), said + ' Trying again every 60s.');
  // Not read again for a moment in the past, or where reading again is off.
  assert.equal(failureSaid(new NetworkError(), { at: '2026-12-10T09:30:00Z', pollSeconds: 15 }), said);
  assert.equal(failureSaid(new NetworkError(), { at: null, pollSeconds: 0 }), said);
  // What the api answered with is said the same way, with or without words
  // of the api's own on the end.
  const gateway = new ApiError(504, 'The dashboard api answered 504');
  assert.equal(failureSaid(gateway, { at: null, pollSeconds: 15 }), 'The dashboard api answered 504. Trying again every 15s.');
  assert.equal(failureSaid(gateway, { at: '2026-12-10T09:30:00Z', pollSeconds: 15 }), 'The dashboard api answered 504');
  assert.equal(
    failureSaid(new ApiError(503, 'The dashboard api answered 503: the database is not answering'), { at: null, pollSeconds: 15 }),
    'The dashboard api answered 503: the database is not answering. Trying again every 15s.',
  );

  // Only the network's failure is one a reader can look into themselves.
  assert.equal(failureHint(new NetworkError()), 'Check your connection. WiFi turned off? Cheap ISP router crashed? Gardener cut the fibre line?');
  assert.equal(failureHint(new ApiError(504, 'The dashboard api answered 504')), null);
});
