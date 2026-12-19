// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Which rows show, in what order, and what each cell and pod says.

import { formatHours, formatMoment, formatScore, formatSpan, hoursBetween } from './format';
import { comparator, statusLabel } from './table';
import type { Cell, Column, DataCell, Row, Table } from './table';
import type { LastRestart, Pod, Status } from './types';

export type Mode = 'products' | 'expanded' | 'workloads';

// --- Cells -------------------------------------------------------------------

// How a Job's one run stands.
export function jobOutcome(cell: DataCell): string {
  const runs = cell.runs;
  if (!runs) return '';
  if (runs.running > 0) return runs.retrying ? 'retrying' : 'running';
  if (runs.completed > 0) return 'completed';
  if (runs.failed > 0) return 'failed';
  return 'no run';
}

// The two things a cell prints: its main text, and a note on the right.
export function cellParts(row: Row, cell: DataCell): { text: string; sub: string } {
  let text = cell.version || '';
  let sub = '';
  const replicas = cell.replicas;
  if (cell.status === 'orphan') {
    // Where a version would be: nothing says what made it, so it is unknown.
    text = 'Unknown';
    if (row.level === 'product') sub = cell.total + ' found';
    else if (replicas && replicas.desired > 0 && row.kind !== 'Pod') sub = replicas.ready + '/' + replicas.desired;
  } else if (cell.status === 'missing') {
    text = 'Missing';
  } else if (row.level === 'product') {
    sub = cell.healthy + '/' + cell.total;
  } else if (cell.status === 'not-reachable') {
    // Its pods are ready, so a count would read as all well. Say what is wrong.
    sub = 'not reachable';
  } else if (cell.rolling && replicas) {
    sub = 'rolling ' + replicas.ready + '/' + replicas.desired;
  } else if (cell.status === 'unsettled' && cell.restarts > 0) {
    sub = cell.restarts + (cell.restarts === 1 ? ' restart' : ' restarts');
  } else if (cell.runs && row.kind === 'Job') {
    sub = jobOutcome(cell);
  } else if (cell.runs) {
    // A CronJob: the good pods out of all the pods its runs have left, good,
    // bad and still running together.
    sub = cell.runs.completed + '/' + (cell.runs.completed + cell.runs.failed + cell.runs.running);
  } else if (replicas && replicas.desired > 0) {
    sub = replicas.ready + '/' + replicas.desired;
  }
  return { text, sub };
}

// How the workload is running, apart from how its version stands against its
// neighbours.
export function runtimeStatus(cell: DataCell): Status {
  const relations: Status[] = ['environment-skipped', 'upgrade-available'];
  if (relations.indexOf(cell.status) < 0) return cell.status;
  const other = cell.also.filter((status) => relations.indexOf(status) < 0)[0];
  return other || 'healthy';
}

// The first Service port that did not answer.
export function unanswered(cell: DataCell): { service: string; port: number; result: string } | null {
  for (const service of cell.services) {
    for (const port of service.ports) {
      if (port.result === 'refused' || port.result === 'timed-out') {
        return { service: service.name, port: port.port, result: port.result };
      }
    }
  }
  return null;
}

// --- Pods --------------------------------------------------------------------

// The class that colours a pod. One on its way out is grey: it is leaving,
// not failing.
export function podStatusClass(pod: Pod): string {
  return pod.status === 'stopping' ? 'silent' : pod.status;
}

// What state the pod is in, as the cluster names it.
export function podPhase(pod: Pod): string {
  if (pod.terminating) return 'Terminating';
  return pod.reason || pod.phase;
}

function ago(hours: number | null): string {
  return hours === null ? '' : formatHours(hours);
}

// How the run before a pod's last restart ended, in one sentence. Each part
// is said only where it is known.
export function restartSaid(last: LastRestart): string {
  const parts: string[] = [];
  if (last.reason) parts.push(last.reason);
  parts.push('exit ' + last.exitCode);
  if (last.signal) parts.push('signal ' + last.signal);
  const finished = formatMoment(last.finishedAt);
  const started = formatMoment(last.startedAt);
  if (finished) parts.push('at ' + finished);
  if (finished && started) {
    parts.push('after running ' + formatSpan((Date.parse(last.finishedAt as string) - Date.parse(last.startedAt as string)) / 1000));
  }
  if (started) parts.push('having started at ' + started);
  const said = parts.join(', ') + '.';
  return said.charAt(0).toUpperCase() + said.slice(1);
}

export function podSaid(pod: Pod, at: Date): string {
  if (pod.job) {
    if (pod.phase === 'Running' || pod.phase === 'Pending') {
      const running = ago(hoursBetween(pod.startedAt, at));
      return (pod.status === 'unsettled' ? 'retrying' : 'running') + (running ? (pod.status === 'unsettled' ? ', ' : ' ') + running : '');
    }
    const ended = ago(hoursBetween(pod.finishedAt || pod.startedAt, at));
    return (pod.phase === 'Failed' ? 'failed' : 'completed') + (ended ? ' ' + ended + ' ago' : '');
  }
  if (pod.terminating) return 'stopping';
  if (pod.reason === 'CrashLoopBackOff') return 'crash loop';
  if (!pod.ready && pod.phase === 'Pending') return 'starting';
  if (!pod.ready) return 'not ready';
  if (pod.restarts > 0) return pod.restarts + (pod.restarts === 1 ? ' restart' : ' restarts');
  const up = ago(hoursBetween(pod.startedAt, at));
  return up ? 'up ' + up : 'up';
}

// Worst first. The pods of a Job or CronJob run are in time order instead,
// newest first, since each is a different run.
export function rankPods(pods: Pod[]): Pod[] {
  return pods.slice().sort((a, b) => {
    if (a.job && b.job) return (b.startedAt || '').localeCompare(a.startedAt || '') || a.name.localeCompare(b.name);
    if (a.ready !== b.ready) return a.ready ? 1 : -1;
    if (a.restarts !== b.restarts) return b.restarts - a.restarts;
    return a.name.localeCompare(b.name);
  });
}

// Each column's pods of a workload, ranked.
export function podLists(row: Row): Pod[][] {
  return row.cells.map((cell) => (cell.state === 'data' ? rankPods(cell.pods) : []));
}

// --- What the filter searches ----------------------------------------------------

// Everything a row shows, as one lower-case string: name, kind, priority with
// and without its commas, and each cell's text. A cell's status is in there
// by name too. The cell does not print it, but it is what the colour says, so
// "skipped" or "upgrade" should find it. Environment names are left out:
// they head columns, and would match every row.
export function rowText(row: Row): string {
  const parts: string[] = [row.name, row.fullName || '', row.kind, formatScore(row.score), String(row.score)];
  row.cells.forEach((cell: Cell) => {
    if (cell.state !== 'data') return;
    const shown = cellParts(row, cell);
    parts.push(shown.text, shown.sub, statusLabel(cell.status));
    cell.also.forEach((status) => parts.push(statusLabel(status)));
  });
  return parts.join('\n').toLowerCase();
}

// The same for a pod's row.
export function podText(pod: Pod, at: Date): string {
  return [pod.name, 'Pod', pod.version || 'Version unknown', podSaid(pod, at), podPhase(pod)].join('\n').toLowerCase();
}

// --- Rows --------------------------------------------------------------------

export interface RowsView {
  mode: Mode;
  sortKey: string;
  sortDir: number;
  filter: string;
  // Workloads opened to show their pods, by row id.
  openWorkloads: Record<string, boolean>;
  // Units opened by hand in Products mode, by unit id.
  opened: Record<string, boolean>;
  // Units closed by hand in Products and workloads mode, by unit id.
  collapsed: Record<string, boolean>;
}

export interface Entry {
  row: Row;
  depth: number;
  // A unit's row, which opens to show its workloads.
  expandable?: boolean;
  expanded?: boolean;
  // A workload's row, which opens to show its pods.
  opens?: boolean;
  open?: boolean;
  // Set when the filter opened it by finding a pod: only pods matching show.
  podNeedle?: string;
}

export function visibleRows(table: Table, view: RowsView): Entry[] {
  const compare = comparator(table, view.sortKey, view.sortDir);
  const needle = view.filter.trim().toLowerCase();
  // The filter looks at everything a row shows, not only its name: its kind,
  // its priority, and every cell's text. So a version, "unknown", "restarts"
  // or "cronjob" all find rows.
  const named = (row: Row) => !needle || row.name.toLowerCase().indexOf(needle) >= 0;
  const matches = (row: Row) => !needle || rowText(row).indexOf(needle) >= 0;
  const rows: Entry[] = [];

  // It reaches pods too, whether or not their workload is open. A workload
  // found only through a pod shows opened, with only the pods that match,
  // under its unit, so the pod is seen with its parents.
  const podHits: Record<string, boolean> = {};
  function hasPodMatching(row: Row): boolean {
    if (!needle || row.level !== 'workload') return false;
    if (podHits[row.id] === undefined) {
      podHits[row.id] = podLists(row).some((list) => list.some((pod) => podText(pod, table.at).indexOf(needle) >= 0));
    }
    return podHits[row.id];
  }
  const found = (row: Row) => matches(row) || hasPodMatching(row);

  // Any workload can be opened to show its pods. A CronJob or Job has them
  // too: the ones its runs left behind, and any running now.
  function workloadEntry(row: Row, depth: number): Entry {
    // A pod with no owner is already the pod: there is nothing under it.
    const opens = row.kind !== 'Pod';
    const byPod = opens && !matches(row) && hasPodMatching(row);
    return {
      row,
      depth,
      opens,
      open: opens && (byPod || !!view.openWorkloads[row.id]),
      podNeedle: byPod ? needle : '',
    };
  }

  if (view.mode === 'workloads') {
    table.groups.forEach((group) => {
      group.workloads.forEach((row) => {
        if (found(row)) rows.push(workloadEntry(row, 0));
      });
    });
    // Orphans stay at the top whatever the sort.
    rows.sort((a, b) => {
      if (a.row.orphan !== b.row.orphan) return a.row.orphan ? -1 : 1;
      return compare(a.row, b.row);
    });
    return rows;
  }

  const groups = table.groups.filter((group) => matches(group.product) || group.workloads.some(found));
  // Orphans stay at the top whatever the sort.
  groups.sort((a, b) => {
    if (a.orphan !== b.orphan) return a.orphan ? -1 : 1;
    return compare(a.product, b.product);
  });
  groups.forEach((group) => {
    // A unit found by its name shows everything in it. Found any other way,
    // by its own cells or through something inside it, it opens to show only
    // what matched.
    const whole = named(group.product);
    const byHand = view.mode === 'expanded' ? !view.collapsed[group.product.id] : !!view.opened[group.product.id];
    const expanded = byHand || (!!needle && !whole);
    rows.push({ row: group.product, depth: 0, expandable: true, expanded });
    if (!expanded) return;
    const children = group.workloads.filter((row) => whole || found(row));
    children.sort(compare);
    children.forEach((row) => rows.push(workloadEntry(row, 1)));
  });
  return rows;
}

// --- Widths ------------------------------------------------------------------

export interface ColumnWidth {
  key: string;
  width: number;
}

// Every column has a width in pixels: the one it was dragged to, or a default
// that fits what is in it. The name column is as wide as its longest name and
// no wider, and the environments share what is left, within limits.
export function columnWidths(
  table: Table,
  rows: Entry[],
  mode: Mode,
  dragged: Record<string, number>,
  available: number,
): ColumnWidth[] {
  let nameWidth = 150;
  let scoreWidth = 92;
  rows.forEach((entry) => {
    const row = entry.row;
    let width = row.name.length * 7.8 + (entry.depth ? 58 : 34) + 18;
    if (mode === 'workloads') width += row.product.length * 6.6 + 10;
    if (width > nameWidth) nameWidth = width;
    const digits = formatScore(row.score).length * 7.7 + 30;
    if (digits > scoreWidth) scoreWidth = digits;
    // An opened workload lists its pods by name, and those are longer.
    if (entry.open) {
      podLists(row).forEach((list) => {
        list.forEach((pod) => {
          const podWidth = pod.name.length * 7 + (entry.depth ? 76 : 52) + 16;
          if (podWidth > nameWidth) nameWidth = podWidth;
        });
      });
    }
  });
  nameWidth = Math.min(440, Math.ceil(nameWidth));
  scoreWidth = Math.ceil(scoreWidth);
  const kindWidth = 100;
  const share = Math.floor((available - 42 - nameWidth - kindWidth - scoreWidth) / Math.max(1, table.columns.length));
  const environmentWidth = Math.max(150, Math.min(250, share));
  const defaults: Record<string, number> = { name: nameWidth, kind: kindWidth, score: scoreWidth };
  return ['name', 'kind', 'score']
    .concat(table.columns.map((column: Column) => 'env:' + column.name))
    .map((key) => ({ key, width: dragged[key] || defaults[key] || environmentWidth }));
}
