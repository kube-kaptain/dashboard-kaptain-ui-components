// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The components drawn to markup, with no browser: enough to know they draw
// what the grid holds and do not fall over.
//
// The fixtures are the full examples of spec-dashboard-kaptain-api, as JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Dashboard } from '../src/Dashboard';
import { Foot, Masthead, SignedOut, Tabs, Toolbar } from '../src/components/Chrome';
import { Detail } from '../src/components/Detail';
import { Grid } from '../src/components/Grid';
import { Metrics } from '../src/components/Metrics';
import { ConfigSheet, HelpSheet } from '../src/components/Sheets';
import { TimeBar } from '../src/components/TimeBar';
import { columnWidths, visibleRows } from '../src/rows';
import type { RowsView } from '../src/rows';
import { buildTable } from '../src/table';
import type { DataCell, Table } from '../src/table';
import { scaleFor } from '../src/timeline';
import type { Config, Grid as GridDocument, Overview, Timeline, Use } from '../src/types';
import { emptyTimeline } from '../src/useTimeline';
import type { UseRead } from '../src/useUse';
import type { Selection } from '../src/view';
import apiGridOutOfDateJson from './fixtures/api-grid-out-of-date.json';
import apiGridJson from './fixtures/api-grid.json';
import apiOverviewJson from './fixtures/api-overview.json';
import configJson from './fixtures/config-full.json';
import gridJson from './fixtures/grid-full.json';
import overviewJson from './fixtures/overview-full.json';
import timelineJson from './fixtures/timeline-full.json';
import useJson from './fixtures/use-full.json';

const grid = gridJson as unknown as GridDocument;
const overview = overviewJson as unknown as Overview;
const nothing = () => undefined;

const VIEW: RowsView = {
  mode: 'expanded',
  sortKey: 'score',
  sortDir: 1,
  filter: '',
  openWorkloads: {},
  opened: {},
  collapsed: {},
};

function drawGrid(table: Table, view: RowsView, selection: Selection | null = null): string {
  const rows = visibleRows(table, view);
  return renderToStaticMarkup(
    <Grid
      table={table}
      rows={rows}
      widths={columnWidths(table, rows, view.mode, {}, 1400)}
      mode={view.mode}
      sortKey={view.sortKey}
      sortDir={view.sortDir}
      selection={selection}
      onSort={nothing}
      onToggleUnit={nothing}
      onToggleWorkload={nothing}
      onSelect={nothing}
      onResize={nothing}
      onResizing={nothing}
    />,
  );
}

test('the grid draws every row, with versions and statuses', () => {
  const html = drawGrid(buildTable(grid, overview.statuses), VIEW);
  ['orphans', 'debug-shell', 'shop-web', 'shop-report', '2.3.1', '2.3.0', 'Unknown'].forEach((text) => {
    assert.ok(html.indexOf(text) >= 0, text + ' is drawn');
  });
  assert.ok(html.indexOf('st-upgrade-available') >= 0);
  assert.ok(html.indexOf('st-orphan') >= 0);
  assert.ok(html.indexOf('is-empty') >= 0, 'a cell not declared is drawn empty');
  assert.ok(html.indexOf('(×4)') >= 0, 'position weights head the columns');
});

test('a column says what its cluster is within, where the api gives it', () => {
  // The first column as the example has it, and the second with none given.
  const columns = grid.columns.map((column, index) => (index === 1 ? { ...column, clusterParent: undefined } : column));
  const html = drawGrid(buildTable({ ...grid, columns }, overview.statuses), VIEW);
  const [first, second] = grid.columns;
  assert.ok(first.clusterParent);
  assert.ok(html.indexOf(first.environment + ', in cluster ' + first.cluster + ' within ' + first.clusterParent) >= 0);
  assert.ok(html.indexOf(second.environment + ', in cluster ' + second.cluster) >= 0);
  assert.equal(html.indexOf(second.environment + ', in cluster ' + second.cluster + ' within'), -1);
});

test('an opened workload lists its pods under it', () => {
  const table = buildTable(grid, overview.statuses);
  const web = table.groups[1].workloads[0];
  const html = drawGrid(table, { ...VIEW, openWorkloads: { [web.id]: true } });
  (web.cells[1] as DataCell).pods.forEach((pod) => assert.ok(html.indexOf(pod.name) >= 0, pod.name + ' is drawn'));
  assert.ok(html.indexOf('r-pod') >= 0);
});

test('an out-of-date column is drawn as one, not as cells', () => {
  const stale = JSON.parse(JSON.stringify(grid)) as GridDocument;
  stale.columns[2].state = 'out-of-date';
  const html = drawGrid(buildTable(stale, overview.statuses), VIEW);
  assert.ok(html.indexOf('out of date!') >= 0);
  assert.ok(html.indexOf('is-out-of-date') >= 0);
  assert.equal(html.indexOf('2.3.0'), -1, 'what the column last said is not shown');
});

test('nothing matching says so', () => {
  const html = drawGrid(buildTable(grid, overview.statuses), { ...VIEW, filter: 'no such thing' });
  assert.ok(html.indexOf('Nothing matches.') >= 0);
});

test('the detail speaks for a product, a workload and a pod', () => {
  const table = buildTable(grid, overview.statuses);
  const web = table.groups[1].workloads[0];
  const pod = (web.cells[1] as DataCell).pods[0];
  const base = { unit: 'shop-product', environment: 'run-shop-test' };
  const product = renderToStaticMarkup(
    <Detail table={table} selection={{ ...base, level: 'product', workload: null, pod: null }} onSelect={nothing} />,
  );
  assert.ok(product.indexOf('Workloads healthy') >= 0);
  assert.ok(product.indexOf('shop-web') >= 0);
  const workload = renderToStaticMarkup(
    <Detail table={table} selection={{ ...base, level: 'workload', workload: web.id, pod: null }} onSelect={nothing} />,
  );
  assert.ok(workload.indexOf('Declared at') >= 0);
  assert.ok(workload.indexOf(pod.name) >= 0);
  assert.ok(workload.indexOf('Memory') >= 0);
  const one = renderToStaticMarkup(
    <Detail table={table} selection={{ ...base, level: 'workload', workload: web.id, pod: pod.name }} onSelect={nothing} />,
  );
  assert.ok(one.indexOf('this pod') >= 0);
  // One that has not restarted says nothing of a last restart.
  assert.ok(one.indexOf('Last restart') < 0);
  const restarted = renderToStaticMarkup(
    <Detail
      table={table}
      selection={{ ...base, level: 'workload', workload: web.id, pod: 'shop-web-7c9d5b6f4d-m4t7z' }}
      onSelect={nothing}
    />,
  );
  assert.ok(restarted.indexOf('Last restart') >= 0);
  assert.ok(restarted.indexOf('container shop-web') >= 0);
  assert.ok(restarted.indexOf('OOMKilled, exit 137, at 10th Dec 2026, 08:51 UTC, after running 4h 12m') >= 0);
  // It left no message, so there is no block for one.
  assert.ok(restarted.indexOf('<pre>') < 0);
  assert.ok(restarted.indexOf('Termination message:') < 0);
  // One that left a message has it shown, and said to be what it is.
  const withMessage = (web.cells[1] as DataCell).pods.filter((candidate) => candidate.name === 'shop-web-7c9d5b6f4d-m4t7z')[0];
  withMessage.lastRestart = { container: 'shop-web', exitCode: 1, message: 'could not reach the database' };
  const said = renderToStaticMarkup(
    <Detail
      table={table}
      selection={{ ...base, level: 'workload', workload: web.id, pod: 'shop-web-7c9d5b6f4d-m4t7z' }}
      onSelect={nothing}
    />,
  );
  assert.ok(said.indexOf('Termination message:') >= 0);
  assert.ok(said.indexOf('<pre>could not reach the database</pre>') >= 0);
  const gone = renderToStaticMarkup(
    <Detail table={table} selection={{ ...base, level: 'workload', workload: 'no/such/row', pod: null }} onSelect={nothing} />,
  );
  assert.ok(gone.indexOf('Nothing to show here') >= 0);
});

test('use that is not of the moment shown is said to be, above the meters', () => {
  const base = { unit: 'shop-product', environment: 'run-shop-test' };
  const web = buildTable(grid, overview.statuses).groups[1].workloads[0];
  const draw = (document: GridDocument, level: 'product' | 'workload', pod: string | null) =>
    renderToStaticMarkup(
      <Detail
        table={buildTable(document, overview.statuses)}
        selection={{ ...base, level, workload: level === 'product' ? null : web.id, pod }}
        onSelect={nothing}
      />,
    );
  const warning = 'Not from this moment. Data from 9th Dec 2026, 14:31 UTC vs requested at 10th Dec 2026, 09:30 UTC.';

  // The api says the use is of the moment: nothing is said.
  assert.ok(draw(grid, 'workload', 'shop-web-7c9d5b6f4d-x2k8q').indexOf('Not from this moment') < 0);

  // The api says test's use was read the day before.
  const stale = JSON.parse(JSON.stringify(grid)) as GridDocument;
  stale.columns[1].useReadAt = '2026-12-09T14:31:00Z';
  stale.columns[1].useIsCurrent = false;
  // For a pod, for its workload and for its product, and before the meters.
  [draw(stale, 'workload', 'shop-web-7c9d5b6f4d-x2k8q'), draw(stale, 'workload', null), draw(stale, 'product', null)].forEach((drawn) => {
    assert.ok(drawn.indexOf(warning) >= 0, drawn);
    assert.ok(drawn.indexOf(warning) < drawn.indexOf('class="meter"'));
  });
  // Another environment's use is of the moment, and says nothing.
  const dev = renderToStaticMarkup(
    <Detail
      table={buildTable(stale, overview.statuses)}
      selection={{ unit: 'shop-product', environment: 'run-shop-dev', level: 'product', workload: null, pod: null }}
      onSelect={nothing}
    />,
  );
  assert.ok(dev.indexOf('Not from this moment') < 0);
});

test('disk use shows where an agent sends it, with what is used of a volume', () => {
  const base = { unit: 'shop-product', environment: 'run-shop-test' };
  const withDisk = JSON.parse(JSON.stringify(grid)) as GridDocument;
  const web = buildTable(withDisk, overview.statuses).groups[1].workloads[0];
  const pod = renderToStaticMarkup(
    <Detail
      table={buildTable(withDisk, overview.statuses)}
      selection={{ ...base, level: 'workload', workload: web.id, pod: 'shop-web-7c9d5b6f4d-x2k8q' }}
      onSelect={nothing}
    />,
  );
  // 31457280 bytes of the 100Mi it asks for.
  assert.ok(pod.indexOf('using 30Mi · request 100Mi · limit 200Mi') >= 0, pod);

  // A pod with a volume claim, and what is used of it.
  const claimed = withDisk.units[1].workloads[0].cells['run-shop-test'].pods[0];
  claimed.resources!.disk = { use: 2097152, volume: 10737418240, volumeUse: 4294967296 };
  const volume = renderToStaticMarkup(
    <Detail
      table={buildTable(withDisk, overview.statuses)}
      selection={{ ...base, level: 'workload', workload: web.id, pod: claimed.name }}
      onSelect={nothing}
    />,
  );
  assert.ok(volume.indexOf('volume using 4Gi of 10Gi') >= 0, volume);

  // An agent that sends no disk use: the meter says so, as before.
  delete claimed.resources!.disk!.use;
  delete claimed.resources!.disk!.volumeUse;
  const without = renderToStaticMarkup(
    <Detail
      table={buildTable(withDisk, overview.statuses)}
      selection={{ ...base, level: 'workload', workload: web.id, pod: claimed.name }}
      onSelect={nothing}
    />,
  );
  assert.ok(without.indexOf('use not collected') >= 0);
  assert.ok(without.indexOf('volume 10Gi') >= 0);
});

test('the tabs, toolbar and key draw from the overview and the grid', () => {
  const table = buildTable(grid, overview.statuses);
  const tabs = renderToStaticMarkup(
    <Tabs overview={overview} tab="pipeline:shop" oneEnvironment={null} oneTable={null} onTab={nothing} />,
  );
  overview.pipelines.forEach((pipeline) => assert.ok(tabs.indexOf(pipeline.displayName) >= 0));
  assert.ok(tabs.indexOf('Only') >= 0);
  assert.ok(tabs.indexOf('st-out-of-date') >= 0, 'a tab with an out-of-date environment says so on its dot');
  const toolbar = renderToStaticMarkup(
    <Toolbar table={table} overview={overview} mode="expanded" onMode={nothing} strategy="default" onStrategy={nothing} onHelp={nothing} />,
  );
  assert.ok(toolbar.indexOf('need a look') >= 0 || toolbar.indexOf('needs a look') >= 0);
  assert.ok(toolbar.indexOf('Out of sequence above dodgy') >= 0);
  const foot = renderToStaticMarkup(<Foot table={table} />);
  assert.ok(foot.indexOf('Not declared') >= 0);
  const mast = renderToStaticMarkup(
    <Masthead title="Dashboard" logoUrl={null} filter="" onFilter={nothing} theme="auto" onTheme={nothing} onConfig={nothing} />,
  );
  assert.ok(mast.indexOf('Show config') < mast.indexOf('dk-filter'), 'the configuration button comes before the filter box');
  assert.ok(mast.indexOf('Show config') >= 0);
});

test('the sheets and the time bar draw', () => {
  const table = buildTable(grid, overview.statuses);
  const help = renderToStaticMarkup(<HelpSheet table={table} strategies={overview.strategies} onClose={nothing} />);
  assert.ok(help.indexOf('One row worked through') >= 0);
  assert.ok(help.indexOf('10,000') >= 0);
  const config = renderToStaticMarkup(
    <ConfigSheet config={configJson as unknown as Config} error={null} format="yaml" onFormat={nothing} onClose={nothing} />,
  );
  assert.ok(config.indexOf('pipelines:') >= 0);
  const draw = (hoursAgo: number, tracking: boolean) =>
    renderToStaticMarkup(
      <TimeBar spanHours={200} hoursAgo={hoursAgo} onHours={nothing} onGlide={nothing} tracking={tracking} onTracking={nothing} scale="log" />,
    );
  const bar = draw(6, false);
  assert.ok(bar.indexOf('6 hours ago') >= 0);
  assert.ok(bar.indexOf('1 week ago') >= 0);
  assert.ok(/<button[^>]*class="track-btn"[^>]*>Static<\/button>/.test(bar), bar);
  // At now and following it.
  const following = draw(0, true);
  assert.ok(/<button[^>]*class="track-btn is-on"[^>]*>Tracking<\/button>/.test(following), following);
  assert.ok(following.indexOf('<output class="dk-time-label">now</output>') >= 0, following);
  // Held at the instant it was paused: that is not now, and does not say so.
  const paused = draw(0, false);
  assert.ok(paused.indexOf('<output class="dk-time-label is-past">a moment ago</output>') >= 0, paused);
  assert.equal(bar.indexOf('timegraph'), -1, 'with no timeline there is no graph');
  assert.equal(bar.indexOf('scale-pick'), -1, 'with nothing to tell of a choice of scale, none is offered');
});

test('the time bar says its scale, and marks each scale in its own way', () => {
  const latestMs = Date.parse('2026-12-10T09:30:00Z');
  const draw = (scale: 'log' | 'linear') =>
    renderToStaticMarkup(
      <TimeBar
        spanHours={504}
        hoursAgo={252}
        onHours={nothing}
        onGlide={nothing}
        tracking={false}
        onTracking={nothing}
        scale={scale}
        onScale={nothing}
        latestMs={latestMs}
      />,
    );
  // Logarithmic: the word, which flips, and a menu button for a bar with no
  // room for it. Its marks say how long ago.
  const log = draw('log');
  assert.ok(/<button[^>]*class="scale-flip"[^>]*>Logarithmic<\/button>/.test(log), log);
  assert.ok(/<button[^>]*class="menu-btn"[^>]*aria-expanded="false"/.test(log), log);
  assert.equal(log.indexOf('time-menu"'), -1, 'the menu is shut until it is asked for');
  assert.ok(log.indexOf('2 weeks ago') >= 0);
  assert.equal(log.indexOf('30 Nov'), -1);
  // Linear: the same the other way about, and its marks are dates, each
  // put where its moment falls.
  const linear = draw('linear');
  assert.ok(/<button[^>]*class="scale-flip"[^>]*>Linear<\/button>/.test(linear), linear);
  assert.ok(linear.indexOf('Mon 30 Nov') >= 0);
  assert.equal(linear.indexOf('weeks ago'), -1);
  assert.ok(/class="time-tick"[^>]*style="left:calc\(8px \+ \(100% - 16px\) \* 0\.50496/.test(linear), linear);
  // Half way back is the middle of the slider on a linear bar, and well to
  // the left of it on a logarithmic one.
  assert.ok(linear.indexOf('max="2000"') >= 0 && linear.indexOf('value="1000"') >= 0, linear);
  assert.ok(log.indexOf('max="700"') >= 0 && log.indexOf('value="150"') >= 0, log);
  assert.equal(linear.indexOf('is-near-an-end'), -1, 'none of these dates is near an end');
  // A mark near an end of the bar is said to be, for a bar with no room to
  // show it beside the end's own: of six hours up to 09:30, 04:00 and 09:00.
  const hours = renderToStaticMarkup(
    <TimeBar spanHours={6} hoursAgo={1} onHours={nothing} onGlide={nothing} tracking={false} onTracking={nothing} scale="linear" onScale={nothing} latestMs={latestMs} />,
  );
  assert.equal((hours.match(/class="time-tick is-near-an-end"/g) || []).length, 2, hours);
});

test('the graphs of use draw what was used at the moment shown', () => {
  const use = useJson as unknown as Use;
  // The hour the example covers, as a window in the past.
  const endMs = Date.parse('2026-12-10T09:30:00Z');
  const scale = scaleFor('linear', 1, endMs, { now: false, whole: false });
  const subject = { environment: 'run-shop-test', kind: 'StatefulSet', name: 'shop-search', pod: null };
  const draw = (at: string, read: UseRead) =>
    renderToStaticMarkup(
      <Metrics
        subject={subject}
        environmentLabel="Test"
        read={read}
        scale={scale}
        latestMs={endMs}
        hoursAgo={(endMs - Date.parse('2026-12-10T' + at + 'Z')) / 3600000}
        onHours={nothing}
        onWindow={nothing}
        onClose={nothing}
      >
        <p>the detail</p>
      </Metrics>,
    );

  // 08:52, in the burst: one pod, asking for 500 millicores and using 910.
  const burst = draw('08:52:00', { use, state: 'read' });
  assert.ok(burst.indexOf('shop-search') >= 0 && burst.indexOf('StatefulSet') >= 0 && burst.indexOf('>Test<') >= 0, burst);
  assert.ok(/<button[^>]*aria-label="Close metrics"/.test(burst));
  ['CPU', 'Memory', 'Storage', 'Volumes'].forEach((name) => assert.ok(burst.indexOf('<b class="ug-name">' + name + '</b>') >= 0, name));
  assert.ok(burst.indexOf('<b class="ug-now">910m</b>') >= 0, burst);
  assert.ok(burst.indexOf('average 540m') >= 0);
  assert.ok(burst.indexOf('most in view 910m') >= 0, 'the burst is the most that was used in the hour');
  assert.ok(burst.indexOf('request 500m') >= 0);
  assert.ok(burst.indexOf('limit none') >= 0);
  assert.ok(burst.indexOf('<b class="ug-now">773Mi</b>') >= 0, 'memory at the same moment');
  assert.ok(burst.indexOf('limit 1Gi') >= 0);
  assert.ok(burst.indexOf('size 10Gi') >= 0, 'the one pod left has the one volume');
  // A line for each run of readings: CPU and memory two each, and disk and
  // its volumes three each, with the span more that nothing was read in.
  assert.equal((burst.match(/class="ug-line ug-line-use"/g) || []).length, 10);
  assert.equal((burst.match(/class="ug-plot can-mark"/g) || []).length, 4);
  assert.ok(burst.indexOf('the detail') >= 0);

  // 09:10, when nothing could be read: every graph says so.
  const gap = draw('09:10:00', { use, state: 'read' });
  assert.equal((gap.match(/class="ug-none">no reading</g) || []).length, 4);
  assert.ok(gap.indexOf('request 500m') >= 0, 'what was asked for is still known');

  // Before anything is read, and where nothing can be.
  assert.ok(draw('09:10:00', { use: null, state: 'reading' }).indexOf('Reading...') >= 0);
  assert.ok(draw('09:10:00', { use: null, state: 'none' }).indexOf('has no use over time to give') >= 0);
  assert.ok(draw('09:10:00', { use: null, state: 'failed' }).indexOf('could not be read') >= 0);
  // A read that failed with something already drawn leaves it, and says so.
  const stale = draw('08:52:00', { use, state: 'failed' });
  assert.ok(stale.indexOf('ug-now') >= 0 && stale.indexOf('this is what was last read') >= 0);

  // The way back to the whole of history is here too, when there is a
  // window to go back from.
  assert.equal(burst.indexOf('zoom-out'), -1);
  const zoomed = renderToStaticMarkup(
    <Metrics subject={subject} environmentLabel="Test" read={{ use, state: 'read' }} scale={scale} latestMs={endMs} hoursAgo={0} onHours={nothing} windowed onWhole={nothing} onClose={nothing} />,
  );
  assert.ok(/<button[^>]*class="zoom-out"[^>]*>Zoom out<\/button><button[^>]*aria-label="Close metrics"/.test(zoomed), 'beside the close button');

  // A pod with no volume claims has the one graph of disk.
  const without: Use = { ...use, samples: use.samples.map(({ volume, ...rest }) => rest), bounds: use.bounds.map(({ volume, ...rest }) => rest) };
  assert.equal(draw('08:52:00', { use: without, state: 'read' }).indexOf('Volumes'), -1);
});

test('a time bar over a window says so, and how to get back', () => {
  const timeline = timelineJson as unknown as Timeline;
  // Two hours that ended at 09:00 on the 10th, looked at a day later, with
  // the moment shown half an hour before the window's end.
  const endMs = Date.parse('2026-12-10T09:00:00Z');
  const bar = renderToStaticMarkup(
    <TimeBar
      spanHours={2}
      hoursAgo={0.5}
      onHours={nothing}
      onGlide={nothing}
      tracking={false}
      onTracking={nothing}
      scale="linear"
      onScale={nothing}
      timeline={timeline}
      latestMs={endMs}
      nowMs={endMs + 24 * 3600000}
      windowed
      onWindow={nothing}
      onWhole={nothing}
    />,
  );
  assert.ok(bar.indexOf('class="timebar has-graph is-windowed"') >= 0, bar);
  assert.ok(/<button[^>]*class="zoom-out"[^>]*>Zoom out<\/button>/.test(bar));
  // Its ends say when they are, not "start" and "now".
  assert.ok(bar.indexOf('10 Dec 07:00') >= 0 && bar.indexOf('10 Dec 09:00') >= 0, bar);
  assert.equal(bar.indexOf('>start<'), -1);
  assert.equal(bar.indexOf('>now<'), -1);
  // How long ago the moment shown is, is from now, not from the bar's end.
  assert.ok(bar.indexOf('<output class="dk-time-label is-past">25 hours ago</output>') >= 0, bar);
  // The graph is of the window alone: pods as they stood at 08:30, and a
  // stretch can be marked out on it.
  assert.ok(bar.indexOf('Pods</span><b>10</b>') >= 0, bar);
  assert.ok(bar.indexOf('class="tg-plot can-mark"') >= 0);
  assert.equal(bar.indexOf('tg-mark"'), -1, 'the deploy at 06:10 is before the window, and has no mark in it');

  // The whole of history has no way back offered, having nowhere to go back to.
  const whole = renderToStaticMarkup(
    <TimeBar spanHours={200} hoursAgo={0} onHours={nothing} onGlide={nothing} tracking onTracking={nothing} timeline={timeline} latestMs={endMs} onWindow={nothing} onWhole={nothing} />,
  );
  assert.equal(whole.indexOf('zoom-out'), -1);
  assert.equal(whole.indexOf('is-windowed'), -1);
});

test('the time bar steps between changes, moves a window along, and names its ends', () => {
  const timeline = timelineJson as unknown as Timeline;
  const endMs = Date.parse('2026-12-10T09:00:00Z');
  const draw = (more: Partial<Parameters<typeof TimeBar>[0]>) =>
    renderToStaticMarkup(
      <TimeBar
        spanHours={2}
        hoursAgo={0.5}
        onHours={nothing}
        onGlide={nothing}
        tracking={false}
        onTracking={nothing}
        timeline={timeline}
        latestMs={endMs}
        nowMs={endMs + 24 * 3600000}
        windowed
        onWhole={nothing}
        {...more}
      />,
    );

  // Nothing is offered that nothing was given to do.
  const bare = draw({});
  ['step-pick', 'shift-btn', 'time-end', 'zone-pick', 'menu-btn'].forEach((part) => assert.equal(bare.indexOf(part), -1, part));

  // The change before and the one after, each offered only if there is one.
  const steps = draw({ onStep: nothing, canStep: { earlier: true, later: false } });
  assert.ok(/<button[^>]*aria-label="Previous change"[^>]*>‹<\/button>/.test(steps), steps);
  assert.equal(/<button[^>]*aria-label="Previous change"[^>]*disabled/.test(steps), false);
  assert.ok(/<button[^>]*aria-label="Next change"[^>]*disabled=""/.test(steps), steps);

  // A window has an arrow at each end, and the bar says it has.
  const shifts = draw({ onShift: nothing, canShift: { earlier: true, later: true } });
  assert.ok(shifts.indexOf('class="timebar has-graph is-windowed has-shifts"') >= 0, shifts);
  assert.ok(shifts.indexOf('aria-label="Move the window earlier"') >= 0 && shifts.indexOf('aria-label="Move the window later"') >= 0);
  // The whole of history has nowhere to be moved to.
  const whole = renderToStaticMarkup(
    <TimeBar spanHours={200} hoursAgo={0} onHours={nothing} onGlide={nothing} tracking onTracking={nothing} latestMs={endMs} onShift={nothing} />,
  );
  assert.equal(whole.indexOf('shift-btn'), -1);

  // The window's two ends, each as a date and time to the minute, in UTC
  // unless the reader's own zone was asked for, and neither to be put past
  // the other, nor the end past now.
  const named = draw({ onStretch: nothing });
  assert.ok(/<input type="datetime-local" max="2026-12-10T08:59" value="2026-12-10T07:00"\/>/.test(named), named);
  assert.ok(/<input type="datetime-local" min="2026-12-10T07:01" max="2026-12-11T09:00" value="2026-12-10T09:00"\/>/.test(named), named);
  assert.ok(named.indexOf('menu-btn') >= 0, 'and a menu for a bar with no room for them');

  // The zone times are written in, for the reader to choose.
  const zoned = draw({ zone: 'utc', onZone: nothing });
  assert.ok(zoned.indexOf('<button type="button" class="is-on" aria-pressed="true">UTC</button>') >= 0, zoned);
  assert.ok(zoned.indexOf('<button type="button" aria-pressed="false">Local</button>') >= 0);
});

test('the graph has its room before there is anything to draw in it', () => {
  // What the bar is given until the real timeline has been read.
  const latestMs = Date.parse('2026-12-10T09:30:00Z');
  const waiting = renderToStaticMarkup(
    <TimeBar
      spanHours={200}
      hoursAgo={0}
      onHours={nothing}
      onGlide={nothing}
      tracking
      onTracking={nothing}
      timeline={emptyTimeline('2026-12-02T01:30:00Z', '2026-12-02T01:30:00Z')}
      latestMs={latestMs}
    />,
  );
  assert.ok(waiting.indexOf('class="timebar has-graph"') >= 0, waiting);
  assert.ok(waiting.indexOf('Pods</span><b>0</b>') >= 0 && waiting.indexOf('Score</span><b>0</b>') >= 0);
  assert.equal((waiting.match(/class="tg-line /g) || []).length, 2, 'both lines, flat');
  // Along the floor of each strip, not across its middle.
  assert.ok(waiting.indexOf('d="M0 21.5H1000"') >= 0 && waiting.indexOf('d="M0 50.5H1000"') >= 0, waiting);
  assert.equal(waiting.indexOf('tg-mark"'), -1);
  assert.equal(waiting.indexOf('reporting'), -1);
  assert.equal(waiting.indexOf('tg-quiet-span'), -1);
});

test('the graph over the time bar draws the tab at the moment shown', () => {
  const timeline = timelineJson as unknown as Timeline;
  // The bar ends at the timeline's end, and history goes back a week.
  const latestMs = Date.parse(timeline.to);
  const draw = (at: string) =>
    renderToStaticMarkup(
      <TimeBar
        spanHours={200}
        hoursAgo={(latestMs - Date.parse(at)) / 3600000}
        onHours={nothing}
        onGlide={nothing}
        tracking={false}
        onTracking={nothing}
        timeline={timeline}
        latestMs={latestMs}
        environmentNames={{ 'run-shop-dev': 'Dev' }}
      />,
    );
  const late = draw('2026-12-10T09:20:00Z');
  assert.ok(late.indexOf('class="timebar has-graph"') >= 0);
  assert.ok(late.indexOf('Pods</span><b>11</b>') >= 0, late);
  assert.ok(late.indexOf('Score</span><b>12,040</b>') >= 0);
  assert.equal(late.indexOf('reporting'), -1, 'every environment reporting needs no saying');
  assert.equal(late.indexOf('tg-deploy'), -1, 'nowhere near a deploy');
  assert.equal((late.match(/class="tg-mark"/g) || []).length, 1, 'one mark for the one deploy');
  assert.ok(late.indexOf('Dev deploy 1.8.0 to 1.8.1. 10th Dec 2026, 06:10 UTC') >= 0, 'a mark says its deploy and when');
  assert.equal((late.match(/class="tg-quiet-span"/g) || []).length, 1, 'the stretch with prod out of date is shaded');
  // While prod was out of date, its pods and score were not counted.
  const quiet = draw('2026-12-10T08:22:00Z');
  assert.ok(quiet.indexOf('Pods</span><b>7</b>') >= 0);
  assert.ok(quiet.indexOf('2 of 3 reporting') >= 0);
  // At the deploy, the deploy is said.
  const deploying = draw('2026-12-10T06:10:00Z');
  assert.ok(deploying.indexOf('<span class="tg-deploy">Dev 1.8.1</span>') >= 0, deploying);
});

// Not examples: what dashboard-kaptain-api itself answered when it was run
// against a real database and given the agent's own test report.
test('what the api really answers is drawn', () => {
  const real = buildTable(apiGridJson as unknown as GridDocument, (apiOverviewJson as unknown as Overview).statuses);
  const html = drawGrid(real, { ...VIEW, openWorkloads: { 'shop-product/Deployment/shop-web': true } });
  ['orphans', 'stray', 'debug-shell', 'shop-web', 'shop-worker', 'shop-report', 'Missing', 'is-no-data'].forEach((text) => {
    assert.ok(html.indexOf(text) >= 0, text + ' is drawn');
  });
  assert.ok(html.indexOf('shop-web-new-x2k8q') >= 0, 'an opened workload lists the pods the api gave');
  const detail = renderToStaticMarkup(
    <Detail
      table={real}
      selection={{ level: 'workload', unit: 'shop-product', workload: 'shop-product/Deployment/shop-web', environment: 'run-shop-test', pod: null }}
      onSelect={nothing}
    />,
  );
  assert.ok(detail.indexOf('Pods ready') >= 0);
  assert.equal(detail.indexOf('Nothing to show here'), -1);
  // The graphs of use are offered only where it is said there are some.
  assert.equal(detail.indexOf('Metrics'), -1);
  const offering = renderToStaticMarkup(
    <Detail
      table={real}
      selection={{ level: 'workload', unit: 'shop-product', workload: 'shop-product/Deployment/shop-web', environment: 'run-shop-test', pod: null }}
      onSelect={nothing}
      onMetrics={nothing}
    />,
  );
  assert.ok(/<button[^>]*>Metrics<\/button>/.test(offering), offering);

  const stale = buildTable(apiGridOutOfDateJson as unknown as GridDocument, (apiOverviewJson as unknown as Overview).statuses);
  assert.equal(stale.groups.length, 0, 'an environment that is out of date adds no rows');
  const empty = drawGrid(stale, VIEW);
  assert.ok(empty.indexOf('out of date!') >= 0);
  assert.ok(empty.indexOf('Nothing has been reported here.') >= 0);
  assert.ok(empty.indexOf('is-out-of-date') >= 0, 'with no rows, the out-of-date column still wears its pattern');
  assert.ok(empty.indexOf('is-no-data') >= 0, 'and a column that has never reported still wears its own');
  assert.equal(empty.indexOf('st-silent'), -1, 'no cell of its own is drawn for a column that has never reported');

  const tabs = renderToStaticMarkup(
    <Tabs overview={apiOverviewJson as unknown as Overview} tab="pipeline:shop" oneEnvironment={null} oneTable={null} onTab={nothing} />,
  );
  assert.ok(tabs.indexOf('Unassigned') >= 0);
  // The api calls the Unassigned tab healthy, since nothing on it is wrong.
  // Its one environment has never reported, so its dot is grey, not green.
  assert.ok(tabs.indexOf('title="No data"') >= 0, 'a tab where nothing has reported says so on its dot');
  assert.equal(tabs.indexOf('st-healthy'), -1, 'and is not painted healthy');
});

test('the dashboard draws before anything has been read', () => {
  const never = () => new Promise<never>(nothing);
  const html = renderToStaticMarkup(
    <Dashboard
      client={{ overview: never, pipelineGrid: never, environmentGrid: never, config: never }}
      storageKey={null}
      theme="dark"
    />,
  );
  assert.ok(html.indexOf('Kaptain Dashboard') >= 0);
  assert.ok(html.indexOf('data-theme="dark"') >= 0);
  assert.ok(html.indexOf('Loading...') >= 0);
});

test('being signed out is said, with a way back in', () => {
  const stale = renderToStaticMarkup(<SignedOut stale />);
  assert.ok(stale.indexOf('Signed out.') >= 0);
  assert.ok(stale.indexOf('Reload to sign in again</button>') >= 0);
  assert.ok(stale.indexOf('What is shown is what was last read.') >= 0);
  const empty = renderToStaticMarkup(<SignedOut stale={false} />);
  assert.equal(empty.indexOf('What is shown is what was last read.'), -1, 'with nothing read yet there is nothing stale to mention');
});
