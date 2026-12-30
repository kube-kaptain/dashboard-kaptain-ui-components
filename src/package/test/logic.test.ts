// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The parts that decide what is shown, without drawing anything.
//
// The fixtures are the full examples of spec-dashboard-kaptain-api, as JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, NetworkError, SignedOutError, createClient } from '../src/client';
import type { Fetch } from '../src/client';
import { compareVersions, formatCpu, formatHours, formatMoment, formatMoments, formatSize, formatSpan, timeSaid } from '../src/format';
import { cellParts, columnWidths, podSaid, podText, restartSaid, rowText, visibleRows } from '../src/rows';
import type { RowsView } from '../src/rows';
import { aggregate, buildTable, comparator, legendCounts, severity, stats, worstStatus } from '../src/table';
import type { DataCell } from '../src/table';
import { glidingAt, heldAt, hoursAtValue, marksFor, pausedAt, sliderMax, valueAtHours } from '../src/timeline';
import type { Grid, Overview } from '../src/types';
import { failureHint, failureSaid } from '../src/useDashboardData';
import { viewFromQuery, viewToQuery, DEFAULT_VIEW } from '../src/view';
import { toYaml } from '../src/yaml';
import gridJson from './fixtures/grid-full.json';
import overviewJson from './fixtures/overview-full.json';

const grid = gridJson as unknown as Grid;
const overview = overviewJson as unknown as Overview;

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
  const marks = marksFor(504);
  assert.equal(marks[marks.length - 1].label, '3 weeks ago');
  const max = sliderMax(marks);
  assert.equal(hoursAtValue(marks, max), 0);
  assert.equal(hoursAtValue(marks, 0), 504);
  [0, 1, 3.5, 24, 100, 504].forEach((hours) => {
    const back = hoursAtValue(marks, valueAtHours(marks, hours));
    assert.ok(Math.abs(back - hours) <= Math.max(0.1, hours * 0.05), hours + ' came back as ' + back);
  });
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
