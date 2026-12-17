// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// What sits around the grid: the masthead, the tabs, the toolbar and the key.

import type { ReactNode } from 'react';
import type { Mode } from '../rows';
import { legendCounts, stats, statusLabel, worstStatus } from '../table';
import type { Table } from '../table';
import type { Overview, OverviewEnvironment, Status } from '../types';
import type { ThemeChoice } from '../view';

export interface Option {
  id: string;
  label: string;
}

export function Segmented(props: { options: Option[]; current: string; onPick: (id: string) => void }) {
  return (
    <span className="seg">
      {props.options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={option.id === props.current ? 'is-on' : undefined}
          aria-pressed={option.id === props.current}
          onClick={() => props.onPick(option.id)}
        >
          {option.label}
        </button>
      ))}
    </span>
  );
}

const THEMES: Option[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export function Masthead(props: {
  title: string | null;
  logoUrl: string | null;
  filter: string;
  onFilter: (filter: string) => void;
  // Null when the host decides the theme, and no choice is offered.
  theme: ThemeChoice | null;
  onTheme: (theme: ThemeChoice) => void;
}) {
  return (
    <header className="mast">
      <div className="brand">
        {props.title !== null && props.logoUrl ? <img className="logo" src={props.logoUrl} alt="Kaptain" /> : null}
        {props.title !== null ? <h1>{props.title}</h1> : null}
      </div>
      <div className="mast-tools">
        <input
          className="dk-filter"
          type="search"
          placeholder="Filter by any text shown"
          value={props.filter}
          aria-label="Filter rows by any text shown"
          onChange={(event) => props.onFilter(event.target.value)}
        />
        {props.theme !== null ? (
          <span className="theme-pick" title="Auto follows your system's light or dark setting">
            <Segmented options={THEMES} current={props.theme} onPick={(id) => props.onTheme(id as ThemeChoice)} />
          </span>
        ) : null}
      </div>
    </header>
  );
}

// --- Signed out --------------------------------------------------------------

// The sign-in in front of the api has run out, and reading has stopped.
// Loading the page afresh is what gets a person sent to sign in again.
export function SignedOut(props: { stale: boolean }) {
  return (
    <div className="errors" role="alert">
      <p>
        Signed out.{' '}
        <button type="button" onClick={() => window.location.reload()}>
          Reload to sign in again
        </button>
      </p>
      {props.stale ? <p>What is shown is what was last read.</p> : null}
    </div>
  );
}

// --- Tabs --------------------------------------------------------------------

function Dot(props: { status: string; title: string }) {
  return <i className={'dot st-' + props.status} title={props.title} />;
}

// The dot on a tab: its worst status. An environment that is out of date
// comes before any status, since no cell can speak for it. A tab where no
// environment has ever reported is grey: with nothing there, nothing is
// wrong, and the worst status alone would paint it healthy.
function tabDot(environments: OverviewEnvironment[], names: string[], worst: Status | null): ReactNode {
  const shown = environments.filter((environment) => names.indexOf(environment.name) >= 0);
  const quiet = shown.filter((environment) => environment.state === 'out-of-date');
  if (quiet.length > 0) {
    return <Dot status="out-of-date" title={'Out of date: ' + quiet.map((environment) => environment.displayName).join(', ')} />;
  }
  if (shown.length > 0 && shown.every((environment) => environment.state === 'no-data')) {
    return <Dot status="silent" title="No data" />;
  }
  if (worst === null) return <Dot status="silent" title="Not known yet" />;
  return <Dot status={worst} title={'Worst status: ' + statusLabel(worst)} />;
}

export function Tabs(props: {
  overview: Overview;
  tab: string;
  // The environment the "Only" tab shows, and its grid if it has been read.
  oneEnvironment: string | null;
  oneTable: Table | null;
  onTab: (tab: string) => void;
}) {
  const { overview } = props;
  const names = overview.environments.map((environment) => environment.name);
  const onOne = props.tab.indexOf('environment:') === 0;
  const current = onOne ? props.tab.slice(12) : props.oneEnvironment && names.indexOf(props.oneEnvironment) >= 0 ? props.oneEnvironment : names[0];
  return (
    <nav className="tabs" aria-label="Pipelines">
      {overview.pipelines.map((pipeline) => (
        <button
          key={pipeline.id}
          type="button"
          className={'tab' + (props.tab === 'pipeline:' + pipeline.id ? ' is-on' : '')}
          title={pipeline.description || ''}
          onClick={() => props.onTab('pipeline:' + pipeline.id)}
        >
          {tabDot(overview.environments, pipeline.environments, pipeline.worstStatus)}
          {pipeline.displayName || pipeline.id}
          <span className="count">
            {pipeline.environments.length} env · {pipeline.workloads}
          </span>
        </button>
      ))}
      {names.length > 0 ? (
        // The last tab: any one environment by itself, chosen from a list. A
        // tab like the others, straight after them, with its worst status as
        // a dot. What sets it apart is the list in it.
        <span className={'tab tab-one' + (onOne ? ' is-on' : '')}>
          {tabDot(overview.environments, [current], props.oneTable ? worstStatus(props.oneTable) : null)}
          <button
            type="button"
            className="tab-one-btn"
            title="One environment by itself, without its pipeline"
            onClick={() => props.onTab('environment:' + current)}
          >
            Only
          </button>
          <select
            aria-label="The environment to show by itself"
            value={current}
            onChange={(event) => props.onTab('environment:' + event.target.value)}
          >
            {overview.environments.map((environment) => (
              <option key={environment.name} value={environment.name}>
                {environment.displayName}
              </option>
            ))}
          </select>
        </span>
      ) : null}
    </nav>
  );
}

// --- Toolbar -----------------------------------------------------------------

const MODES: Option[] = [
  { id: 'products', label: 'Products' },
  { id: 'expanded', label: 'Products and workloads' },
  { id: 'workloads', label: 'Workloads' },
];

function Stat(props: { count: number; one: string; many: string }) {
  if (props.count === 0) return null;
  return (
    <span className="stat">
      <b>{props.count}</b> {props.count === 1 ? props.one : props.many}
    </span>
  );
}

export function Toolbar(props: {
  table: Table | null;
  overview: Overview;
  mode: Mode;
  onMode: (mode: Mode) => void;
  strategy: string;
  onStrategy: (strategy: string) => void;
  onHelp: () => void;
}) {
  // What is on the tab, as a few numbers beside the priority rule: how much
  // there is, and how much of it wants looking at.
  const counted = props.table ? stats(props.table) : null;
  return (
    <section className="toolbar">
      <div className="tool">
        <span className="cap">View</span>
        <Segmented options={MODES} current={props.mode} onPick={(id) => props.onMode(id as Mode)} />
      </div>
      <div className="tool">
        <span className="cap">Priority rule</span>
        <select aria-label="Priority rule" value={props.strategy} onChange={(event) => props.onStrategy(event.target.value)}>
          {props.overview.strategies.map((strategy) => (
            <option key={strategy.id} value={strategy.id}>
              {strategy.displayName || strategy.id}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="q"
          aria-label="How priority is worked out"
          title="How priority is worked out"
          disabled={!props.table}
          onClick={props.onHelp}
        >
          ?
        </button>
      </div>
      {counted ? (
        <div className="tool stats" aria-label="What is on this tab">
          <Stat count={counted.products} one="product" many="products" />
          <Stat count={counted.apps} one="app" many="apps" />
          <Stat count={counted.bundles} one="bundle" many="bundles" />
          <Stat count={counted.others} one="other" many="others" />
          <Stat count={counted.workloads} one="workload" many="workloads" />
          <Stat count={counted.pods} one="pod" many="pods" />
          <Stat count={counted.orphans} one="orphan" many="orphans" />
          <span className={'stat' + (counted.wanting > 0 ? ' is-wanting' : '')}>
            <b>{counted.wanting}</b> {counted.wanting === 1 ? 'needs a look' : 'need a look'}
          </span>
        </div>
      ) : null}
    </section>
  );
}

// --- Foot --------------------------------------------------------------------

export function Foot(props: { table: Table | null; onConfig: () => void }) {
  const table = props.table;
  const counts = table ? legendCounts(table) : {};
  // Out of date and no data are said of a whole environment, so their counts
  // are of columns.
  const quiet = table ? table.columns.filter((column) => column.state === 'out-of-date').length : 0;
  const silent = table ? table.columns.filter((column) => column.state === 'no-data').length : 0;
  return (
    <footer className="foot">
      <div className="legend">
        {table
          ? table.statusOrder.map((status) => (
              <span key={status} className={'chip st-' + status + (counts[status] ? '' : ' is-zero')}>
                {statusLabel(status)}
                <b>{counts[status] || 0}</b>
              </span>
            ))
          : null}
        {table ? (
          <>
            <span className={'chip chip-out-of-date' + (quiet ? '' : ' is-zero')}>
              Out of date<b>{quiet}</b>
            </span>
            <span className={'chip chip-no-data' + (silent ? '' : ' is-zero')}>
              No data<b>{silent}</b>
            </span>
            <span className="chip st-empty">
              Not declared<b>{counts.undeclared || 0}</b>
            </span>
            <span className="chip chip-also">
              RHS band: 2nd status
              <i className="also st-upgrade-available" aria-hidden="true" />
            </span>
          </>
        ) : null}
      </div>
      <div className="foot-end">
        <button type="button" className="btn btn-quiet" onClick={props.onConfig}>
          Show pipeline configuration
        </button>
      </div>
    </footer>
  );
}
