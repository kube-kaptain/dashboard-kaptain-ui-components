// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The whole dashboard as one component: it reads the api, keeps what the
// reader has chosen, and draws the page.
//
// It fills the height its container gives it. The grid takes what is left
// between the bars and scrolls inside itself, so the bars never move.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createClient } from './client';
import type { DashboardClient, Fetch } from './client';
import { Foot, Masthead, SignedOut, Tabs, Toolbar } from './components/Chrome';
import { Detail } from './components/Detail';
import { Grid } from './components/Grid';
import { Metrics } from './components/Metrics';
import { ConfigSheet, HelpSheet } from './components/Sheets';
import type { ConfigFormat } from './components/Sheets';
import { TimeBar } from './components/TimeBar';
import type { Direction } from './components/TimeBar';
import { setZone } from './format';
import type { Zone } from './format';
import defaultLogo from './kaptain-logo.png';
import { columnWidths, visibleRows } from './rows';
import type { Mode } from './rows';
import { buildTable, findGroup, findWorkloadRow } from './table';
import { stepFrom, stepsOf } from './timegraph';
import { glidingAt, heldAt, momentIn, pausedAt, shifted, windowOf, zoomAround, zoomTo } from './timeline';
import type { ScaleKind, Zoom } from './timeline';
import type { Config } from './types';
import { useBarScale } from './useBarScale';
import { useDashboardData } from './useDashboardData';
import { subjectOf } from './usegraph';
import type { UseSubject } from './usegraph';
import { emptyTimeline, useTimeline } from './useTimeline';
import { useUse } from './useUse';
import { DEFAULT_VIEW, viewOfZoom, zoomOfView } from './view';
import type { Selection, ThemeChoice, View } from './view';

export interface DashboardProps {
  /**
   * Whatever comes before /api in the api's address. Empty when the api is
   * served from the page's own origin.
   */
  apiBaseUrl?: string;
  /** For a host that adds its own credentials to each request. */
  fetch?: Fetch;
  /** In place of the two above, for a host that reads the api its own way. */
  client?: DashboardClient;
  /**
   * The heading. Null leaves the heading and logo out, for a host that has
   * its own.
   */
  title?: string | null;
  logoUrl?: string | null;
  /**
   * Set by a host that has its own light and dark setting. Left out, the
   * reader chooses, and the choice is offered in the corner.
   */
  theme?: 'light' | 'dark';
  /** Where to start: what a link said. Anything left out is as last used. */
  initialView?: Partial<View>;
  /** Called whenever what a link could say changes. */
  onViewChange?: (view: View) => void;
  /**
   * The name under which choices are remembered in the browser. Null
   * remembers nothing.
   */
  storageKey?: string | null;
  /** How often now is read again. Zero never does. */
  pollSeconds?: number;
}

// What is remembered from one visit to the next.
interface Remembered {
  tab?: string;
  mode?: Mode;
  strategy?: string | null;
  sortKey?: string;
  sortDir?: 1 | -1;
  widths?: Record<string, number>;
  configFormat?: ConfigFormat;
  oneEnvironment?: string | null;
  theme?: ThemeChoice;
  scale?: ScaleKind;
  zone?: Zone;
}

function recall(storageKey: string | null): Remembered {
  if (!storageKey || typeof window === 'undefined') return {};
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) || '{}');
    return saved && typeof saved === 'object' ? (saved as Remembered) : {};
  } catch {
    return {}; // a private window, or nothing saved
  }
}

function remember(storageKey: string | null, value: Remembered): void {
  if (!storageKey || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // A private window: nothing to keep.
  }
}

function toTimestamp(moment: number): string {
  return new Date(Math.round(moment / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function Dashboard(props: DashboardProps) {
  const storageKey = props.storageKey === undefined ? 'dashboard-kaptain' : props.storageKey;
  const pollSeconds = props.pollSeconds === undefined ? 15 : props.pollSeconds;
  const client = useMemo(
    () => props.client || createClient(props.apiBaseUrl || '', props.fetch),
    [props.client, props.apiBaseUrl, props.fetch],
  );

  const saved = useMemo(() => recall(storageKey), [storageKey]);
  const initial = props.initialView || {};

  const [view, setView] = useState<View>(() => ({
    ...DEFAULT_VIEW,
    tab: saved.tab || '',
    mode: saved.mode || DEFAULT_VIEW.mode,
    strategy: saved.strategy || null,
    sortKey: saved.sortKey || DEFAULT_VIEW.sortKey,
    sortDir: saved.sortDir === -1 ? -1 : 1,
    scale: saved.scale === 'log' || saved.scale === 'linear' ? saved.scale : DEFAULT_VIEW.scale,
    ...initial,
  }));
  // The moment shown, in milliseconds. Null is now. It follows the slider at
  // once; the view's own moment follows a little behind, so the api is asked
  // once the slider rests and not for every step along the way.
  // A link to a window in the past, and to no moment in it, is to its end.
  const [moment, setMoment] = useState<number | null>(() => {
    if (initial.at) return Date.parse(initial.at);
    const linked = zoomOfView({ ...DEFAULT_VIEW, ...initial });
    return linked ? linked.endMs : null;
  });
  const [widths, setWidths] = useState<Record<string, number>>(saved.widths || {});
  const [configFormat, setConfigFormat] = useState<ConfigFormat>(saved.configFormat === 'json' ? 'json' : 'yaml');
  const [oneEnvironment, setOneEnvironment] = useState<string | null>(saved.oneEnvironment || null);
  // Tracking is on exactly when no moment is held: a link to a moment holds
  // it, and a page opened without one is at now and follows it.
  const [tracking, setTracking] = useState<boolean>(() => {
    const linked = zoomOfView({ ...DEFAULT_VIEW, ...initial });
    return !initial.at && !(linked && linked.endMs !== null);
  });
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(saved.theme || 'auto');
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);
  // The zone every time on the page is written in: UTC unless the reader
  // has chosen their own. Told to what writes a time before anything draws.
  const [zone, setZoneChoice] = useState<Zone>(saved.zone === 'local' ? 'local' : 'utc');
  setZone(zone);

  const [openWorkloads, setOpenWorkloads] = useState<Record<string, boolean>>({});
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [selection, setSelection] = useState<Selection | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  // The pod or workload whose use over time is being graphed, in place of
  // the page. Null when it is not. It is what was picked when the graphs
  // were asked for, and stays that however the moment shown is moved: the
  // grid of another moment may not have it at all.
  const [metrics, setMetrics] = useState<UseSubject | null>(null);
  const [config, setConfig] = useState<{ config: Config | null; error: string | null }>({ config: null, error: null });
  const [resizing, setResizing] = useState(false);
  const [available, setAvailable] = useState(1200);
  const appRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);

  const data = useDashboardData(client, {
    tab: view.tab,
    at: view.at,
    strategy: view.strategy,
    oneEnvironment,
    pollSeconds,
  });
  const overview = data.overview;

  // --- Keeping things in step ----------------------------------------------------

  useEffect(() => {
    remember(storageKey, {
      tab: view.tab,
      mode: view.mode,
      strategy: view.strategy,
      sortKey: view.sortKey,
      sortDir: view.sortDir,
      widths,
      configFormat,
      oneEnvironment,
      theme: themeChoice,
      scale: view.scale,
      zone,
    });
  }, [storageKey, view.tab, view.mode, view.strategy, view.sortKey, view.sortDir, view.scale, widths, configFormat, oneEnvironment, themeChoice, zone]);

  const onViewChange = useRef(props.onViewChange);
  onViewChange.current = props.onViewChange;
  useEffect(() => {
    if (onViewChange.current) onViewChange.current(view);
  }, [view]);

  useEffect(() => {
    const at = moment === null ? null : toTimestamp(moment);
    if (at === null) {
      setView((previous) => (previous.at === null ? previous : { ...previous, at: null }));
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setView((previous) => (previous.at === at ? previous : { ...previous, at }));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [moment]);

  // A tab nobody has chosen yet, or one that is no longer there, becomes the
  // first there is.
  useEffect(() => {
    if (!overview) return;
    const known =
      overview.pipelines.some((pipeline) => 'pipeline:' + pipeline.id === view.tab) ||
      overview.environments.some((environment) => 'environment:' + environment.name === view.tab);
    if (known) return;
    const first = overview.pipelines[0]
      ? 'pipeline:' + overview.pipelines[0].id
      : overview.environments[0]
        ? 'environment:' + overview.environments[0].name
        : '';
    if (first !== view.tab) setView((previous) => ({ ...previous, tab: first }));
  }, [overview, view.tab]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const changed = () => setSystemDark(query.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);

  useEffect(() => {
    const element = appRef.current;
    if (!element) return undefined;
    setAvailable(element.clientWidth || 1200);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth || 1200));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The detail sits over the bottom of the grid. The grid is told how tall
  // it is, to leave that much room under its last row, and how much of
  // itself has to stay showing above it: its header and one row.
  const detailShown = selection !== null;
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const head = stage.querySelector<HTMLElement>('.grid thead');
    const row = stage.querySelector<HTMLElement>('.grid tbody tr');
    stage.style.setProperty('--detail-keep', (head ? head.offsetHeight : 0) + (row ? row.offsetHeight : 0) + 'px');
    const detail = stage.querySelector<HTMLElement>('.detail');
    if (!detail) {
      stage.style.setProperty('--detail-height', '0px');
      return undefined;
    }
    const measure = () => stage.style.setProperty('--detail-height', detail.offsetHeight + 'px');
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(detail);
    return () => observer.disconnect();
  }, [detailShown]);

  // What was picked is brought into the strip of the grid left showing
  // above the detail. Only when the pick changes: after that the grid is the
  // reader's to scroll.
  const picked = selection ? [selection.level, selection.unit, selection.workload, selection.environment, selection.pod].join('|') : '';
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !picked) return;
    const wrap = stage.querySelector<HTMLElement>('.grid-wrap');
    const detail = stage.querySelector<HTMLElement>('.detail');
    const chosen = stage.querySelector('.grid .is-selected');
    const row = chosen ? chosen.closest('tr') : null;
    if (!wrap || !detail || !row) return;
    const head = wrap.querySelector<HTMLElement>('.grid thead');
    const box = wrap.getBoundingClientRect();
    const top = box.top + (head ? head.offsetHeight : 0);
    const bottom = box.bottom - detail.offsetHeight;
    const at = row.getBoundingClientRect();
    if (at.bottom > bottom) wrap.scrollTop += at.bottom - bottom;
    else if (at.top < top) wrap.scrollTop -= top - at.top;
  }, [picked]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (showConfig) setShowConfig(false);
      else if (showHelp) setShowHelp(false);
      else if (metrics) setMetrics(null);
      else if (selection) setSelection(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showConfig, showHelp, metrics, selection]);

  useEffect(() => {
    if (!showConfig) return undefined;
    const controller = new AbortController();
    setConfig({ config: null, error: null });
    client.config(controller.signal).then(
      (read) => setConfig({ config: read, error: null }),
      (error) => {
        if (!controller.signal.aborted) setConfig({ config: null, error: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => controller.abort();
  }, [client, showConfig]);

  // --- What is drawn -----------------------------------------------------------

  const statuses = overview ? overview.statuses : undefined;
  const table = useMemo(
    () => (data.grid && data.gridTab === view.tab ? buildTable(data.grid, statuses) : null),
    [data.grid, data.gridTab, view.tab, statuses],
  );
  const oneTable = useMemo(() => (data.oneGrid ? buildTable(data.oneGrid, statuses) : null), [data.oneGrid, statuses]);

  const rows = useMemo(
    () =>
      table
        ? visibleRows(table, {
            mode: view.mode,
            sortKey: view.sortKey,
            sortDir: view.sortDir,
            filter: view.filter,
            openWorkloads,
            opened,
            collapsed,
          })
        : [],
    [table, view.mode, view.sortKey, view.sortDir, view.filter, openWorkloads, opened, collapsed],
  );
  const columns = useMemo(
    () => (table ? columnWidths(table, rows, view.mode, widths, available) : []),
    [table, rows, view.mode, widths, available],
  );

  const history = data.history;
  const latestMs = history ? Date.parse(history.latest) : Date.now();
  const earliestMs = history && history.earliest ? Date.parse(history.earliest) : latestMs;
  // The stretch the time bar covers: the whole of history, or the window
  // the reader chose. The moment shown is always somewhere on it.
  const zoom = useMemo(() => zoomOfView({ from: view.from, to: view.to, span: view.span }), [view.from, view.to, view.span]);
  const { startMs, endMs } = windowOf(zoom, earliestMs, latestMs);
  const spanHours = Math.max(0, (endMs - startMs) / 3600000);
  const hoursAgo = Math.max(0, Math.min(spanHours, (endMs - (moment === null ? latestMs : moment)) / 3600000));

  // What use over time can be graphed of what is picked: a workload, or one
  // of its pods.
  const subject = useMemo(() => {
    if (!table || !selection) return null;
    const group = findGroup(table, selection.unit);
    return subjectOf(selection, group && selection.workload ? findWorkloadRow(group, selection.workload) : undefined);
  }, [table, selection]);
  // The graphs follow the pick: another pick while they are open is graphed
  // in its place, and with nothing picked they close.
  const pickedSubject = useRef(subject);
  pickedSubject.current = subject;
  useEffect(() => {
    setMetrics((open) => (open === null ? null : picked ? pickedSubject.current : null));
  }, [picked]);
  // The scale everything along the time bar is laid out on, the graphs of
  // use included.
  const bar = useBarScale(view.scale, spanHours, endMs, latestMs, zoom !== null, zone);
  const use = useUse(client, {
    subject: metrics,
    startMs,
    endMs,
    endsNow: bar.endsNow,
    stretch: zoom === null ? 'whole' : zoom.endMs === null ? 'span:' + zoom.spanMs : view.from + '|' + view.to,
    nowMs: latestMs,
  });

  // The tab over the whole of history, for the graph over the time bar.
  const timelineRead = useTimeline(client, {
    tab: view.tab,
    strategy: view.strategy,
    earliest: history && history.earliest ? history.earliest : null,
    latestMs,
  });
  const timeline = timelineRead.timeline;
  // Until it has been read, the graph draws one with nothing in it: it has
  // its room from the first, and nothing moves when the real one arrives.
  // Only where there is none to be had does the graph give up its room.
  const earliest = history && history.earliest ? history.earliest : null;
  const awaited = useMemo(() => (earliest ? emptyTimeline(earliest, earliest) : null), [earliest]);
  const graphed = timeline || (timelineRead.none ? null : awaited);
  // The moments the graph changes at, to step the moment shown between.
  const steps = useMemo(() => (timeline ? stepsOf(timeline) : []), [timeline]);
  const shownMs = moment === null ? latestMs : moment;
  const environmentNames = useMemo(() => {
    const names: Record<string, string> = {};
    (overview ? overview.environments : []).forEach((environment) => {
      names[environment.name] = environment.displayName;
    });
    return names;
  }, [overview]);

  const theme = props.theme || (themeChoice === 'auto' ? (systemDark ? 'dark' : 'light') : themeChoice);
  const title = props.title === undefined ? 'Kaptain Dashboard' : props.title;
  const logoUrl = props.logoUrl === undefined ? defaultLogo : props.logoUrl;

  function change(part: Partial<View>) {
    setView((previous) => ({ ...previous, ...part }));
  }

  function pickTab(tab: string) {
    if (tab.indexOf('environment:') === 0) setOneEnvironment(tab.slice(12));
    setSelection(null);
    change({ tab });
  }

  function sortBy(key: string) {
    if (view.sortKey === key) change({ sortDir: view.sortDir === 1 ? -1 : 1 });
    else change({ sortKey: key, sortDir: 1 });
  }

  function toggleUnit(unitId: string) {
    if (view.mode === 'expanded') setCollapsed((previous) => ({ ...previous, [unitId]: !previous[unitId] }));
    else setOpened((previous) => ({ ...previous, [unitId]: !previous[unitId] }));
  }

  // Choosing what is already chosen closes the detail.
  function select(next: Selection) {
    const same =
      selection !== null &&
      selection.level === next.level &&
      selection.unit === next.unit &&
      selection.workload === next.workload &&
      selection.environment === next.environment &&
      selection.pod === next.pod;
    setSelection(same ? null : next);
  }

  function resize(key: string, width: number | null) {
    setWidths((previous) => {
      const next = { ...previous };
      if (width === null) delete next[key];
      else next[key] = width;
      return next;
    });
  }

  function setZoom(next: Zoom | null) {
    change(viewOfZoom(next));
  }

  // A window that has been following now stops where it is, once the view
  // no longer follows now: the moment held would otherwise slide out of it.
  function stay() {
    if (zoom && zoom.endMs === null) setZoom({ spanMs: zoom.spanMs, endMs: latestMs });
  }

  // The reader put the time bar somewhere, by dragging it or by a mark: the
  // view holds that moment, and no longer follows now.
  function holdHours(hours: number) {
    setTracking(false);
    setMoment(heldAt(hours, endMs));
    stay();
  }

  // The time bar on its way back to now.
  function glideHours(hours: number) {
    setMoment(glidingAt(hours, endMs));
  }

  // The tracking button. Off holds the moment shown. On leaves the moment
  // to the time bar, which glides back to now, unless the bar covers a
  // window: then the window is moved to end at now, as long as it was, and
  // the view is at now at once.
  function track(on: boolean) {
    setTracking(on);
    if (!on) {
      setMoment(pausedAt(moment, latestMs));
      stay();
    } else if (zoom) {
      setZoom({ spanMs: zoom.spanMs, endMs: null });
      setMoment(null);
    }
  }

  // The reader marked out a stretch of the graph over the bar: that becomes
  // the window. The moment shown stays if it is inside it, and goes to the
  // nearer end if it is not.
  function zoomHours(fromHours: number, toHours: number) {
    stretchTo(endMs - fromHours * 3600000, endMs - toHours * 3600000);
  }

  // The same, with the stretch's two ends given as moments: as when they
  // are named, each by its date and time.
  function stretchTo(oneMs: number, otherMs: number) {
    windowTo(zoomTo(oneMs, otherMs, latestMs, tracking));
  }

  // A window put in place. One that stays where it is holds the view to
  // it: the moment shown stays if it is inside, and goes to the nearer end
  // if it is not. One that follows now leaves the view following now.
  function windowTo(next: Zoom) {
    setZoom(next);
    if (next.endMs === null) return;
    const stretch = windowOf(next, earliestMs, latestMs);
    setTracking(false);
    setMoment(momentIn(moment === null ? latestMs : moment, stretch.startMs, stretch.endMs));
  }

  // The window moved along by half its length.
  function shiftWindow(direction: Direction) {
    if (zoom) windowTo(shifted(zoom, direction, earliestMs, latestMs));
  }

  // The moment shown, stepped to the change before it or the one after.
  // A window goes with it, if the change is outside the window.
  function stepTo(direction: Direction) {
    const to = stepFrom(steps, moment === null ? latestMs : moment, direction);
    if (to === null) return;
    setTracking(false);
    setMoment(to);
    if (zoom) setZoom(zoomAround(zoom, to, earliestMs, latestMs));
  }

  return (
    <div className={'dk-root' + (resizing ? ' is-resizing' : '') + (metrics ? ' is-metrics' : '') + (zoom !== null ? ' is-zoomed' : '')} data-theme={theme}>
      <div className="dk-wide">
        <div className="dk-app" ref={appRef}>
          <Masthead
            title={title}
            logoUrl={logoUrl}
            filter={view.filter}
            onFilter={(filter) => change({ filter })}
            theme={props.theme ? null : themeChoice}
            onTheme={setThemeChoice}
            onConfig={() => setShowConfig(true)}
          />

          {data.signedOut ? (
            <SignedOut stale={overview !== null} />
          ) : data.error ? (
            <div className="errors" role="alert">
              <p>{data.error}</p>
              {data.hint ? <p>{data.hint}</p> : null}
              {overview ? <p>What is shown is what was last read.</p> : null}
            </div>
          ) : null}

          {overview ? (
            <>
              <Tabs overview={overview} tab={view.tab} oneEnvironment={oneEnvironment} oneTable={oneTable} onTab={pickTab} />
              <Toolbar
                table={table}
                overview={overview}
                mode={view.mode}
                onMode={(mode) => {
                  setSelection(null);
                  change({ mode });
                }}
                strategy={table ? table.strategy.id : overview.strategy}
                onStrategy={(strategy) => change({ strategy })}
                onHelp={() => setShowHelp(true)}
              />
              <main className="stage" ref={stageRef}>
                <div className="grid-wrap">
                  {table ? (
                    <Grid
                      table={table}
                      rows={rows}
                      widths={columns}
                      mode={view.mode}
                      sortKey={view.sortKey}
                      sortDir={view.sortDir}
                      selection={selection}
                      onSort={sortBy}
                      onToggleUnit={toggleUnit}
                      onToggleWorkload={(rowId) => setOpenWorkloads((previous) => ({ ...previous, [rowId]: !previous[rowId] }))}
                      onSelect={select}
                      onResize={resize}
                      onResizing={setResizing}
                    />
                  ) : (
                    <p className="loading">{overview.pipelines.length === 0 && overview.environments.length === 0 ? 'No environments are configured.' : 'Loading...'}</p>
                  )}
                </div>
                {table && selection ? (
                  <Detail table={table} selection={selection} onSelect={setSelection} onMetrics={subject ? () => setMetrics(subject) : undefined} />
                ) : null}
              </main>
              {/* The key gives its room to the detail while one is open. */}
              {table && selection ? null : <Foot table={table} />}
            </>
          ) : data.error || data.signedOut ? null : (
            <p className="loading">Loading...</p>
          )}

          {showConfig ? (
            <ConfigSheet
              config={config.config}
              error={config.error}
              format={configFormat}
              onFormat={setConfigFormat}
              onClose={() => setShowConfig(false)}
            />
          ) : null}
          {showHelp && table && overview ? (
            <HelpSheet table={table} strategies={overview.strategies} onClose={() => setShowHelp(false)} />
          ) : null}
        </div>
      </div>

      {metrics ? (
        <Metrics
          subject={metrics}
          environmentLabel={environmentNames[metrics.environment] || metrics.environment}
          read={use}
          scale={bar.scale}
          latestMs={endMs}
          hoursAgo={hoursAgo}
          onHours={holdHours}
          onWindow={zoomHours}
          windowed={zoom !== null}
          onWhole={() => setZoom(null)}
          onClose={() => setMetrics(null)}
        >
          {table && selection ? <Detail table={table} selection={selection} onSelect={setSelection} /> : null}
        </Metrics>
      ) : null}

      {overview ? (
        <TimeBar
          spanHours={spanHours}
          hoursAgo={hoursAgo}
          onHours={holdHours}
          onGlide={glideHours}
          tracking={tracking}
          onTracking={track}
          onStep={stepTo}
          canStep={{ earlier: stepFrom(steps, shownMs, -1) !== null, later: stepFrom(steps, shownMs, 1) !== null }}
          scale={view.scale}
          onScale={(scale) => change({ scale })}
          timeline={graphed}
          latestMs={endMs}
          nowMs={latestMs}
          windowed={zoom !== null}
          onWindow={zoomHours}
          onStretch={stretchTo}
          onShift={shiftWindow}
          canShift={{ earlier: startMs > earliestMs + 1000, later: endMs < latestMs - 1000 }}
          onWhole={() => setZoom(null)}
          zone={zone}
          onZone={setZoneChoice}
          environmentNames={environmentNames}
        />
      ) : null}
    </div>
  );
}
