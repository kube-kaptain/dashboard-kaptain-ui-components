// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The two sheets that open over the page: how priority is worked out, and the
// pipeline configuration.

import type { MouseEvent, ReactNode } from 'react';
import { formatScore } from '../format';
import { bandWeight, statusLabel } from '../table';
import type { Row, Table } from '../table';
import type { Config, OverviewStrategy } from '../types';
import { toYaml } from '../yaml';
import { Segmented } from './Chrome';

const BAND_NAMES: Record<string, string> = {
  'broken': 'Broken',
  'dodgy': 'Dodgy',
  'out-of-sequence': 'Out of sequence',
  'changed': 'Changed',
};

function bandName(band: string): string {
  return BAND_NAMES[band] || band;
}

// The workload with the highest priority on the tab.
function topRow(table: Table): Row | null {
  let top: Row | null = null;
  for (const group of table.groups) {
    for (const row of group.workloads) {
      if (top === null || row.score > top.score) top = row;
    }
  }
  return top;
}

function Sheet(props: { label: string; prose?: boolean; onClose: () => void; head: ReactNode; children: ReactNode }) {
  // A click on the backdrop closes it. A click inside the sheet does not.
  const scrim = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) props.onClose();
  };
  return (
    <div className="scrim" onClick={scrim}>
      <section className={'sheet' + (props.prose ? ' prose' : '')} role="dialog" aria-label={props.label}>
        <header className="sheet-head">
          <h2>{props.label}</h2>
          {props.head}
          <button type="button" className="x" aria-label="Close" onClick={props.onClose}>
            ✕
          </button>
        </header>
        {props.children}
      </section>
    </div>
  );
}

// Explains the rule in use, with this tab's own numbers and one of its own
// rows worked through, so nobody has to take the sort on trust.
export function HelpSheet(props: { table: Table; strategies: OverviewStrategy[]; onClose: () => void }) {
  const { table } = props;
  const strategy = table.strategy;
  const ordered = table.ordered && table.columns.length > 1;
  const bands = strategy.bands.slice().reverse(); // worst first

  // The row at the top of the sort, worked through.
  const example = topRow(table);
  const counted: { label: string; status: string; weight: number; position: number }[] = [];
  if (example) {
    example.cells.forEach((cell, index) => {
      if (cell.state !== 'data') return;
      const weight = bandWeight(table, cell.status);
      if (weight === 0) return;
      counted.push({ label: table.columns[index].label, status: cell.status, weight, position: table.columns[index].weight });
    });
  }

  return (
    <Sheet label="How priority is worked out" prose onClose={props.onClose} head={null}>
      <div className="prose-body">
        <p className="lead">
          Priority is a number used for sorting, and for nothing else. It puts what most needs a look at the top and what is fine
          at the bottom.
        </p>

        <h3>How a row gets its number</h3>
        <ol>
          <li>
            Every cell has a status, and every status belongs to a <b>band</b>. Each band has a weight.
          </li>
          {ordered ? (
            <>
              <li>
                Every column has a <b>position weight</b>. The later the environment, the more it weighs.
              </li>
              <li>A cell is worth its band’s weight times its column’s position weight.</li>
            </>
          ) : (
            <li>The columns here have no order, so a cell is simply worth its band’s weight.</li>
          )}
          <li>The row’s priority is its cells added up.</li>
        </ol>

        <h3>The bands, worst first</h3>
        <table className="plain">
          <thead>
            <tr>
              <th>Band</th>
              <th>Statuses in it</th>
              <th className="num">Weight on this tab</th>
            </tr>
          </thead>
          <tbody>
            {bands.map((band) => {
              const statuses = table.statusOrder.filter((status) => table.statusBands[status] === band.id);
              return (
                <tr key={band.id}>
                  <td>
                    <span className={'chip st-' + (statuses[0] || 'silent')}>{bandName(band.id)}</span>
                  </td>
                  <td>{statuses.map(statusLabel).join(', ')}</td>
                  <td className="num">{formatScore(band.weight)}</td>
                </tr>
              );
            })}
            <tr>
              <td>None</td>
              <td>Healthy, no data, not declared</td>
              <td className="num">0</td>
            </tr>
          </tbody>
        </table>
        <p>
          Each band weighs {formatScore(table.factor)} times the one below it. That gap is chosen from the number of columns on the
          tab, so that everything a lower band could add up to still falls short of a single cell of the band above. One broken
          cell therefore outranks any amount of dodgy, and so on down.
        </p>

        {ordered ? (
          <>
            <h3>The columns on this tab</h3>
            <table className="plain narrow">
              <thead>
                <tr>
                  <th>Environment</th>
                  <th className="num">Position weight</th>
                </tr>
              </thead>
              <tbody>
                {table.columns.map((column) => (
                  <tr key={column.name}>
                    <td>{column.label}</td>
                    <td className="num">{column.weight}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              The weights double from one column to the next. A problem in one environment therefore outweighs the same problem in
              every environment before it put together: the last column matters most.
            </p>
          </>
        ) : null}

        {example && example.score > 0 ? (
          <>
            <h3>One row worked through</h3>
            <p>
              <b>{example.name}</b> is at the top of this tab. Its cells that count:
            </p>
            <table className="plain">
              <thead>
                <tr>
                  <th>Environment</th>
                  <th>Status</th>
                  <th className="num">Band × position</th>
                  <th className="num">Worth</th>
                </tr>
              </thead>
              <tbody>
                {counted.map((line) => (
                  <tr key={line.label}>
                    <td>{line.label}</td>
                    <td>{statusLabel(line.status)}</td>
                    <td className="num">
                      {formatScore(line.weight)} × {line.position}
                    </td>
                    <td className="num">{formatScore(line.weight * line.position)}</td>
                  </tr>
                ))}
                <tr className="sum">
                  <td colSpan={3}>Priority</td>
                  <td className="num">{formatScore(example.score)}</td>
                </tr>
              </tbody>
            </table>
          </>
        ) : null}

        <h3>The rules you can choose</h3>
        <ul className="rules">
          {props.strategies.map((candidate) => (
            <li key={candidate.id}>
              <b>{candidate.displayName || candidate.id}</b>
              {candidate.id === strategy.id ? ' (in use)' : ''}
              <br />
              {candidate.description || ''}
            </li>
          ))}
        </ul>

        <h3>Also worth knowing</h3>
        <ul>
          <li>A cell that is two things at once counts only as the worse of them.</li>
          <li>A product’s row is scored from its own cells, each of which shows the worst thing inside it.</li>
          <li>Orphans count as broken, and stay at the top however the grid is sorted.</li>
          <li>An environment that is out of date has no cells, so it adds nothing to any row.</li>
          <li>Priority is only the default sort. Click any column heading to sort by that instead.</li>
        </ul>
      </div>
    </Sheet>
  );
}

export type ConfigFormat = 'yaml' | 'json';

// The api's config as it serves it back. config is null while it loads.
export function ConfigSheet(props: {
  config: Config | null;
  error: string | null;
  format: ConfigFormat;
  onFormat: (format: ConfigFormat) => void;
  onClose: () => void;
}) {
  let text = 'Loading...';
  if (props.error) text = props.error;
  else if (props.config) text = props.format === 'json' ? JSON.stringify(props.config, null, 2) : toYaml(props.config);
  return (
    <Sheet
      label="Pipeline configuration"
      onClose={props.onClose}
      head={
        <Segmented
          options={[
            { id: 'yaml', label: 'YAML' },
            { id: 'json', label: 'JSON' },
          ]}
          current={props.format}
          onPick={(id) => props.onFormat(id as ConfigFormat)}
        />
      }
    >
      <pre className="code">{text}</pre>
    </Sheet>
  );
}
