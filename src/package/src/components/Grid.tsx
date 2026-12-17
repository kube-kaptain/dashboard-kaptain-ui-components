// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The grid: one row for each product, workload and pod showing, one column
// for each environment.

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { formatHours, formatScore } from '../format';
import { cellParts, podLists, podPhase, podSaid, podStatusClass, podText } from '../rows';
import type { ColumnWidth, Entry, Mode } from '../rows';
import { statusLabel } from '../table';
import type { Cell, Column, Row, Table } from '../table';
import type { Selection } from '../view';

export interface GridProps {
  table: Table;
  rows: Entry[];
  widths: ColumnWidth[];
  mode: Mode;
  sortKey: string;
  sortDir: number;
  selection: Selection | null;
  onSort: (key: string) => void;
  onToggleUnit: (unitId: string) => void;
  onToggleWorkload: (rowId: string) => void;
  onSelect: (selection: Selection) => void;
  onResize: (key: string, width: number | null) => void;
  onResizing: (active: boolean) => void;
}

// What an out-of-date column says when pointed at.
export function outOfDateTitle(column: Column): string {
  return (
    column.label +
    ' is out of date' +
    (column.quietHours === null ? '.' : ': it last reported ' + formatHours(column.quietHours) + ' ago.') +
    ' Nothing it said then can be relied on now, so nothing of it is shown.'
  );
}

// What a column that has never reported says when pointed at.
export function noDataTitle(column: Column): string {
  return column.label + ' is expected but has never reported. Nothing is known of it, so nothing is shown.';
}

function scoreTitle(row: Row, table: Table): string {
  const bands = Object.keys(row.parts);
  if (bands.length === 0) return 'No priority: healthy, or no data';
  return (
    bands.map((band) => band + ' ×' + row.parts[band]).join(', ') + '. Each band is ' + table.factor + ' times the one below.'
  );
}

function isSelected(selection: Selection | null, row: Row, environment: string): boolean {
  if (!selection || selection.environment !== environment || selection.pod) return false;
  if (row.level === 'product') return selection.level === 'product' && selection.unit === row.id;
  return selection.level === 'workload' && selection.workload === row.id;
}

// Where nothing is laid out there is nothing to measure, and React says so
// loudly if asked.
const useLaidOut = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function Grid(props: GridProps) {
  const { table, rows, widths, mode, selection } = props;
  const tableRef = useRef<HTMLTableElement | null>(null);
  const drag = useRef<{
    key: string;
    startX: number;
    startWidth: number;
    column: HTMLTableColElement;
    tableWidth: number;
    width: number;
    moved: boolean;
  } | null>(null);

  // A column that is out of date, or has never reported, is one pattern from
  // top to bottom. Each of its cells shows the piece of the pattern that falls
  // at its own height, so the bands and the words run unbroken across the rows.
  useLaidOut(() => {
    const element = tableRef.current;
    if (!element) return;
    const cells = element.querySelectorAll<HTMLElement>('td.is-whole-column');
    for (let index = 0; index < cells.length; index++) {
      cells[index].style.backgroundPosition = '0 ' + -cells[index].offsetTop + 'px';
    }
  });

  const totalWidth = widths.reduce((sum, column) => sum + column.width, 0);

  // Drag the grip at a header's edge. While dragging only the column and the
  // table are touched, so it follows the pointer; the width is kept once, on
  // release. Double-click a grip to give the column its default back.
  function gripDown(event: ReactPointerEvent<HTMLSpanElement>, index: number) {
    const element = tableRef.current;
    if (!element) return;
    event.preventDefault();
    const column = element.querySelectorAll('col')[index];
    drag.current = {
      key: widths[index].key,
      startX: event.clientX,
      startWidth: widths[index].width,
      column,
      tableWidth: totalWidth,
      width: widths[index].width,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    props.onResizing(true);
  }

  function gripMove(event: ReactPointerEvent<HTMLSpanElement>) {
    const state = drag.current;
    const element = tableRef.current;
    if (!state || !element) return;
    const width = Math.max(56, Math.round(state.startWidth + event.clientX - state.startX));
    if (width === state.startWidth && !state.moved) return; // a click, or the first half of a double-click
    state.moved = true;
    state.width = width;
    state.column.style.width = width + 'px';
    element.style.width = state.tableWidth + width - state.startWidth + 'px';
  }

  function gripUp() {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    props.onResizing(false);
    if (state.moved) props.onResize(state.key, state.width);
  }

  // The place to grab a column's edge is centred on the line between two
  // headers: half of it is the end of one header and half the start of the
  // next. Both halves resize the column on the left of the line.
  function grip(index: number): ReactNode {
    const one = (target: number, before: boolean) => (
      <span
        key={before ? 'before' : 'after'}
        className={'rz' + (before ? ' rz-before' : '')}
        title="Drag to resize. Double-click to reset."
        onPointerDown={(event) => gripDown(event, target)}
        onPointerMove={gripMove}
        onPointerUp={gripUp}
        onPointerCancel={gripUp}
        onDoubleClick={() => props.onResize(widths[target].key, null)}
      />
    );
    return (
      <>
        {one(index, false)}
        {index > 0 ? one(index - 1, true) : null}
      </>
    );
  }

  function sortHead(key: string, label: string): ReactNode {
    const active = props.sortKey === key;
    return (
      <button type="button" className={'sort' + (active ? ' is-active' : '')} onClick={() => props.onSort(key)}>
        {label}
        <span className="arrow" aria-hidden="true">
          {active ? (props.sortDir === 1 ? '▾' : '▴') : ''}
        </span>
      </button>
    );
  }

  // The cell of a column that speaks as a whole: out of date, or never
  // reported. Either way nothing is known of any one cell, so none is drawn.
  // Nothing for a column that is reporting.
  function wholeColumnCell(column: Column): ReactNode {
    if (column.state === 'out-of-date') {
      return <td key={column.name} className="cell is-whole-column is-out-of-date" title={outOfDateTitle(column)} />;
    }
    if (column.state === 'no-data') {
      return <td key={column.name} className="cell is-whole-column is-no-data" title={noDataTitle(column)} />;
    }
    return null;
  }

  function cell(row: Row, value: Cell, column: Column): ReactNode {
    if (value.state === 'out-of-date' || value.state === 'silent') return wholeColumnCell(column);
    if (value.state === 'undeclared') {
      return (
        <td key={column.name} className="cell is-empty" title={(row.orphan ? 'Not found in ' : 'Not declared in ') + column.label} />
      );
    }
    const parts = cellParts(row, value);
    // What else is true of the cell, as a strip down its right-hand side.
    const also = value.also;
    const said = statusLabel(value.status) + (also.length ? '. Also: ' + also.map(statusLabel).join(', ') : '');
    const label = said + (value.version ? '. Version ' + value.version : '') + '. ' + row.name + ' in ' + column.label;
    return (
      <td key={column.name} className="cell">
        <button
          type="button"
          className={'pill st-' + value.status + (isSelected(selection, row, column.name) ? ' is-selected' : '')}
          style={also.length ? { paddingRight: 8 + also.length * 7 } : undefined}
          title={said}
          aria-label={label}
          onClick={() =>
            props.onSelect({
              level: row.level,
              unit: row.unitId,
              workload: row.level === 'workload' ? row.id : null,
              environment: column.name,
              pod: null,
            })
          }
        >
          <span className="txt">{parts.text}</span>
          {parts.sub ? <span className="sub">{parts.sub}</span> : null}
          {also.length ? (
            <span className="alsos" aria-hidden="true">
              {also.map((status) => (
                <i key={status} className={'also st-' + status} />
              ))}
            </span>
          ) : null}
        </button>
      </td>
    );
  }

  // The pods of an opened workload, as rows under it: one row to a pod, named
  // for the pod. A pod lives in one environment, so only that column's cell
  // is filled. The rows run environment by environment in column order, each
  // environment's worst pod first, so during a rollout the pods coming up and
  // going down lead their group. The cell carries the pod's version, which
  // differs between pods while a rollout is under way.
  function podRows(entry: Entry): ReactNode[] {
    const row = entry.row;
    let lists = podLists(row);
    // Opened by the filter finding a pod: show only the pods it found.
    if (entry.podNeedle) {
      const needle = entry.podNeedle;
      lists = lists.map((list) => list.filter((pod) => podText(pod, table.at).indexOf(needle) >= 0));
    }
    const className = 'r-pod' + (entry.depth ? ' is-child' : '');
    const result: ReactNode[] = [];
    lists.forEach((list, at) => {
      const column = table.columns[at];
      list.forEach((pod) => {
        const selected =
          selection && selection.pod === pod.name && selection.environment === column.name && selection.workload === row.id;
        result.push(
          <tr key={row.id + '/pod/' + column.name + '/' + pod.name} className={className}>
            <td className="c-name" title={pod.name}>
              <span className="pod-n">{pod.name}</span>
            </td>
            <td className="c-kind">Pod</td>
            <td className="c-score" />
            {table.columns.map((other, index) => {
              if (other.state !== 'reporting') return wholeColumnCell(other);
              if (index !== at) return <td key={other.name} className="cell" />;
              return (
                <td key={other.name} className="cell">
                  <button
                    type="button"
                    className={'pill st-' + podStatusClass(pod) + (selected ? ' is-selected' : '')}
                    title={pod.name + ': ' + podPhase(pod)}
                    onClick={() =>
                      props.onSelect({ level: 'workload', unit: row.unitId, workload: row.id, environment: column.name, pod: pod.name })
                    }
                  >
                    <span className="txt">{pod.version || 'Version unknown'}</span>
                    <span className="sub">{podSaid(pod, table.at)}</span>
                  </button>
                </td>
              );
            })}
          </tr>,
        );
      });
    });
    if (result.length === 0) {
      result.push(
        <tr key={row.id + '/no-pods'} className={className}>
          <td className="c-name">
            <span className="pod-n">no pods</span>
          </td>
          <td className="c-kind" />
          <td className="c-score" />
          {table.columns.map((other) =>
            other.state !== 'reporting' ? wholeColumnCell(other) : <td key={other.name} className="cell" />,
          )}
        </tr>,
      );
    }
    return result;
  }

  function nameCell(entry: Entry): ReactNode {
    const row = entry.row;
    if (entry.expandable) {
      return (
        <button
          type="button"
          className="twist"
          aria-expanded={!!entry.expanded}
          title={(entry.expanded ? 'Hide' : 'Show') + ' workloads'}
          onClick={() => props.onToggleUnit(row.id)}
        >
          <span className="chev" aria-hidden="true">
            {entry.expanded ? '▾' : '▸'}
          </span>
          <span className="nm">{row.name}</span>
        </button>
      );
    }
    const of = mode === 'workloads' ? <span className="of">{row.product}</span> : null;
    if (entry.opens) {
      return (
        <>
          <button
            type="button"
            className="twist"
            aria-expanded={!!entry.open}
            title={(entry.open ? 'Hide' : 'Show') + ' pods'}
            onClick={() => props.onToggleWorkload(row.id)}
          >
            <span className="chev" aria-hidden="true">
              {entry.open ? '▾' : '▸'}
            </span>
            <span className="nm">{row.name}</span>
          </button>
          {of}
        </>
      );
    }
    // Nothing to open, but the name still lines up with the ones that do.
    return (
      <>
        <span className="twist">
          <span className="chev" />
          <span className="nm">{row.name}</span>
        </span>
        {of}
      </>
    );
  }

  const body: ReactNode[] = [];
  rows.forEach((entry) => {
    const row = entry.row;
    body.push(
      <tr key={row.id} className={'r-' + row.level + (entry.depth ? ' is-child' : '') + (row.score === 0 ? ' is-quiet' : '')}>
        <td className="c-name">{nameCell(entry)}</td>
        <td className="c-kind">{row.kind}</td>
        <td className="c-score" title={scoreTitle(row, table)}>
          {formatScore(row.score)}
        </td>
        {row.cells.map((value, index) => cell(row, value, table.columns[index]))}
      </tr>,
    );
    if (entry.open) podRows(entry).forEach((podRow) => body.push(podRow));
  });

  return (
    <table ref={tableRef} className="grid" style={{ width: totalWidth }}>
      <colgroup>
        {widths.map((column) => (
          <col key={column.key} style={{ width: column.width }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th className="c-name">
            {sortHead('name', 'Name')}
            {grip(0)}
          </th>
          <th className="c-kind">
            {sortHead('kind', 'Kind')}
            {grip(1)}
          </th>
          <th className="c-score">
            {sortHead('score', 'Priority')}
            {grip(2)}
          </th>
          {table.columns.map((column, index) => (
            // One line: the name, any marker, then the position weight. The
            // heading is the display name. The real name is in the hover text.
            <th
              key={column.name}
              className="c-env"
              title={
                column.name +
                (column.cluster ? ', in cluster ' + column.cluster : '') +
                (column.cluster && column.clusterParent ? ' within ' + column.clusterParent : '') +
                (column.state === 'out-of-date' ? '. ' + outOfDateTitle(column) : '')
              }
            >
              {sortHead('env:' + column.name, column.label)}
              {column.state === 'out-of-date' ? <span className="flag f-out-of-date">out of date!</span> : null}
              {column.state === 'no-data' ? <span className="flag f-silent">no data</span> : null}
              {column.deploying ? <span className="flag f-deploy">deploying</span> : null}
              {table.ordered ? (
                <span className="weight" title="Position weight in the priority">
                  (×{column.weight})
                </span>
              ) : null}
              {grip(3 + index)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.length > 0 ? (
          body
        ) : table.groups.length === 0 ? (
          // No environment here has anything to show, so there are no rows.
          // The columns still say why: one that is out of date, or has never
          // reported, wears its pattern.
          <tr className="r-none">
            <td className="nothing" colSpan={3}>
              Nothing has been reported here.
            </td>
            {table.columns.map((column) => wholeColumnCell(column) || <td key={column.name} className="cell" />)}
          </tr>
        ) : (
          <tr>
            <td className="nothing" colSpan={3 + table.columns.length}>
              Nothing matches.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
