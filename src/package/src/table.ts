// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// A grid as the api answers it, turned into what is drawn: columns, and rows
// that each hold one cell for every column.
//
// The api has already judged everything. Nothing here decides a status or a
// priority: it only lays out what was said, and adds up what the api leaves
// to the reader, such as a product's resources.

import { compareVersions, hoursBetween } from './format';
import type {
  EnvironmentState,
  Grid,
  GridStrategy,
  Overview,
  Pod,
  Relation,
  ServiceResult,
  Status,
  UnitKind,
  WorkloadCell,
} from './types';

export const STATUS_LABELS: Record<Status, string> = {
  'orphan': 'Orphan',
  'missing': 'Missing',
  'down': 'Down',
  'not-reachable': 'Not reachable',
  'unsettled': 'Unsettled',
  'environment-skipped': 'Environment skipped',
  'upgrade-available': 'Upgrade available',
  'healthy': 'Healthy',
};

// Worst first. Used when the overview has not arrived to say.
export const DEFAULT_STATUSES: { id: Status; band: string }[] = [
  { id: 'orphan', band: 'broken' },
  { id: 'missing', band: 'broken' },
  { id: 'down', band: 'broken' },
  { id: 'not-reachable', band: 'broken' },
  { id: 'unsettled', band: 'dodgy' },
  { id: 'environment-skipped', band: 'out-of-sequence' },
  { id: 'upgrade-available', band: 'changed' },
  { id: 'healthy', band: 'none' },
];

export function statusLabel(status: string): string {
  return (STATUS_LABELS as Record<string, string>)[status] || status;
}

export interface Column {
  name: string;
  label: string;
  cluster: string;
  // Empty where the config does not say.
  clusterParent: string;
  state: EnvironmentState;
  weight: number;
  version?: string;
  // Hours since it last reported, as of the moment shown.
  quietHours: number | null;
  deploying: boolean;
  // When the use shown for its pods was read, where that is not the moment
  // shown. Not there where the use is of the moment, or none is given.
  useFrom?: string;
}

// A cell with something in it.
export interface DataCell {
  state: 'data';
  status: Status;
  // What else is true of it, worst first.
  also: Status[];
  version?: string;
  relation?: Relation;
  // For a unit's row: how many workloads it has here, and how many are well.
  total: number;
  healthy: number;
  // For a workload's row.
  replicas?: { desired: number; ready: number };
  rolling: boolean;
  restarts: number;
  runs?: { completed: number; failed: number; running: number; retrying: boolean };
  services: ServiceResult[];
  pods: Pod[];
}

// undeclared: the environment does not declare the row. silent and
// out-of-date are said of the whole column, not of the cell. silent: the
// environment has never reported. out-of-date: it has stopped reporting.
export type Cell = DataCell | { state: 'undeclared' } | { state: 'silent' } | { state: 'out-of-date' };

export interface Row {
  id: string;
  level: 'product' | 'workload';
  name: string;
  fullName?: string;
  kind: string;
  // The unit the row belongs to: its id, and the name it shows.
  unitId: string;
  product: string;
  orphan: boolean;
  score: number;
  // For each band that scored, the position weights it scored in, summed.
  parts: Record<string, number>;
  cells: Cell[];
  path?: string;
  project?: string;
}

export interface Group {
  kind: UnitKind;
  orphan: boolean;
  product: Row;
  workloads: Row[];
}

export interface Table {
  at: Date;
  scope: Grid['scope'];
  ordered: boolean;
  strategy: GridStrategy;
  factor: number;
  statusOrder: Status[];
  statusBands: Record<string, string>;
  columns: Column[];
  groups: Group[];
}

const UNIT_KINDS: Record<UnitKind, string> = {
  'product': 'Product',
  'app': 'App',
  'bundle': 'Bundle',
  'set': 'Set',
  'standalone': 'Standalone',
  'orphan-set': 'Orphan set',
};

function emptyCell(state: EnvironmentState): Cell {
  if (state === 'out-of-date') return { state: 'out-of-date' };
  if (state === 'no-data') return { state: 'silent' };
  return { state: 'undeclared' };
}

function workloadCell(cell: WorkloadCell): DataCell {
  return {
    state: 'data',
    status: cell.status,
    also: cell.also || [],
    version: cell.version,
    relation: cell.relation,
    total: 0,
    healthy: 0,
    replicas: cell.replicas,
    rolling: !!cell.rolling,
    restarts: cell.restarts || 0,
    runs: cell.runs ? { ...cell.runs, retrying: !!cell.runs.retrying } : undefined,
    services: cell.services || [],
    pods: cell.pods || [],
  };
}

export function buildTable(grid: Grid, statuses?: Overview['statuses']): Table {
  const known = statuses && statuses.length > 0 ? statuses : DEFAULT_STATUSES;
  const at = new Date(grid.at);
  const statusBands: Record<string, string> = {};
  known.forEach((status) => {
    statusBands[status.id] = status.band;
  });

  const columns: Column[] = grid.columns.map((column) => ({
    name: column.environment,
    label: column.displayName || column.environment,
    cluster: column.cluster || '',
    clusterParent: column.clusterParent || '',
    state: column.state,
    weight: column.positionWeight,
    version: column.version,
    quietHours: hoursBetween(column.lastReportAt, at),
    deploying: !!column.deploy && column.deploy.state === 'deploying',
    useFrom: column.useIsCurrent === false ? column.useReadAt : undefined,
  }));

  const groups: Group[] = (grid.units || []).map((unit) => {
    const orphan = unit.kind === 'orphan-set';
    const product: Row = {
      id: unit.id,
      level: 'product',
      name: unit.name,
      fullName: unit.fullName,
      kind: UNIT_KINDS[unit.kind] || unit.kind,
      unitId: unit.id,
      product: unit.name,
      orphan,
      score: unit.priority || 0,
      parts: unit.priorityParts || {},
      cells: grid.columns.map((column) => {
        const cell = unit.cells[column.environment];
        if (!cell || column.state !== 'reporting') return emptyCell(column.state);
        return {
          state: 'data',
          status: cell.status,
          also: cell.also || [],
          version: cell.version,
          relation: cell.relation,
          total: cell.workloads.total,
          healthy: cell.workloads.healthy,
          rolling: false,
          restarts: 0,
          services: [],
          pods: [],
        };
      }),
    };
    const workloads: Row[] = (unit.workloads || []).map((workload) => ({
      id: workload.id,
      level: 'workload',
      name: workload.name,
      kind: workload.kind,
      unitId: unit.id,
      product: unit.name,
      orphan,
      score: workload.priority || 0,
      parts: workload.priorityParts || {},
      path: workload.path,
      project: workload.project,
      cells: grid.columns.map((column) => {
        const cell = workload.cells[column.environment];
        if (!cell || column.state !== 'reporting') return emptyCell(column.state);
        return workloadCell(cell);
      }),
    }));
    return { kind: unit.kind, orphan, product, workloads };
  });

  return {
    at,
    scope: grid.scope,
    ordered: grid.scope.ordered,
    strategy: grid.strategy,
    factor: grid.strategy.bandFactor,
    statusOrder: known.map((status) => status.id),
    statusBands,
    columns,
    groups,
  };
}

// --- Order -------------------------------------------------------------------

// The band's place among those that score, counting from one. Nothing for a
// status that scores nothing.
function bandPlace(table: Table, status: string): number {
  const band = table.statusBands[status];
  for (let index = 0; index < table.strategy.bands.length; index++) {
    if (table.strategy.bands[index].id === band) return index + 1;
  }
  return 0;
}

// Worse is larger. The band decides; inside a band, the order the statuses
// are listed in.
export function severity(table: Table, status: string): number {
  const order = table.statusOrder.indexOf(status as Status);
  return bandPlace(table, status) * 100 + (order < 0 ? 0 : table.statusOrder.length - order);
}

// What one cell of a status is worth before its column's weight.
export function bandWeight(table: Table, status: string): number {
  const place = bandPlace(table, status);
  return place === 0 ? 0 : table.strategy.bands[place - 1].weight;
}

export function worstStatus(table: Table): Status {
  let worst: Status = 'healthy';
  table.groups.forEach((group) => {
    group.product.cells.forEach((cell) => {
      if (cell.state === 'data' && severity(table, cell.status) > severity(table, worst)) worst = cell.status;
    });
  });
  return worst;
}

// The key is name, kind, score, or env: and an environment's name. dir is 1
// for the key's natural order and -1 for its reverse. Score and environment
// columns are worst first by nature; names are A to Z. Ties always fall back
// to the name, A to Z.
export function comparator(table: Table, key: string, dir: number): (a: Row, b: Row) => number {
  let column = -1;
  if (key.indexOf('env:') === 0) {
    const name = key.slice(4);
    table.columns.forEach((candidate, index) => {
      if (candidate.name === name) column = index;
    });
  }
  function cellRank(cell: Cell): number {
    return cell.state === 'data' ? severity(table, cell.status) : -1;
  }
  return (a, b) => {
    let diff = 0;
    if (key === 'kind') {
      diff = a.kind.localeCompare(b.kind);
    } else if (key === 'name') {
      diff = a.name.localeCompare(b.name);
    } else if (column >= 0) {
      const left = a.cells[column];
      const right = b.cells[column];
      diff = cellRank(right) - cellRank(left);
      if (diff === 0 && left.state === 'data' && right.state === 'data' && left.version && right.version) {
        diff = compareVersions(left.version, right.version);
      }
    } else {
      diff = b.score - a.score;
    }
    if (diff !== 0) return diff * dir;
    return a.name.localeCompare(b.name);
  };
}

// --- Finding things ------------------------------------------------------------

export function findGroup(table: Table, unitId: string): Group | undefined {
  return table.groups.filter((group) => group.product.id === unitId)[0];
}

export function findWorkloadRow(group: Group, workloadId: string): Row | undefined {
  return group.workloads.filter((row) => row.id === workloadId)[0];
}

export function columnIndex(table: Table, environment: string): number {
  for (let index = 0; index < table.columns.length; index++) {
    if (table.columns[index].name === environment) return index;
  }
  return -1;
}

// --- Sums --------------------------------------------------------------------

export interface Measure {
  request: number;
  limit: number;
  // Null where no pod said what it uses.
  use: number | null;
  // For disk: what the pods' volume claims ask for, and what is used of it.
  volume?: number;
  volumeUse?: number | null;
}

export interface Summary {
  pods: number;
  desired: number;
  ready: number;
  restarts: number;
  // In hours. Null when no pod is running.
  uptime: { average: number; minimum: number; maximum: number } | null;
  cpu: Measure;
  memory: Measure;
  disk: Measure;
}

function sumOf(pods: Pod[], pick: (pod: Pod) => number | undefined): number {
  return pods.reduce((sum, pod) => sum + (pick(pod) || 0), 0);
}

function useOf(pods: Pod[], pick: (pod: Pod) => number | undefined): number | null {
  const known = pods.filter((pod) => pick(pod) !== undefined);
  return known.length === 0 ? null : sumOf(known, pick);
}

// Sums and spreads over any set of pods: one pod's, one workload's, or a
// product's.
export function aggregate(pods: Pod[], at: Date): Summary {
  const uptimes: number[] = [];
  pods.forEach((pod) => {
    const hours = hoursBetween(pod.startedAt, at);
    if (hours !== null) uptimes.push(hours);
  });
  return {
    pods: pods.length,
    desired: pods.length,
    ready: pods.filter((pod) => pod.ready).length,
    restarts: sumOf(pods, (pod) => pod.restarts),
    uptime:
      uptimes.length === 0
        ? null
        : {
            average: uptimes.reduce((sum, hours) => sum + hours, 0) / uptimes.length,
            minimum: Math.min.apply(null, uptimes),
            maximum: Math.max.apply(null, uptimes),
          },
    cpu: {
      request: sumOf(pods, (pod) => pod.resources?.cpu?.request),
      limit: sumOf(pods, (pod) => pod.resources?.cpu?.limit),
      use: useOf(pods, (pod) => pod.resources?.cpu?.use),
    },
    memory: {
      request: sumOf(pods, (pod) => pod.resources?.memory?.request),
      limit: sumOf(pods, (pod) => pod.resources?.memory?.limit),
      use: useOf(pods, (pod) => pod.resources?.memory?.use),
    },
    disk: {
      request: sumOf(pods, (pod) => pod.resources?.disk?.request),
      limit: sumOf(pods, (pod) => pod.resources?.disk?.limit),
      volume: sumOf(pods, (pod) => pod.resources?.disk?.volume),
      use: useOf(pods, (pod) => pod.resources?.disk?.use),
      volumeUse: useOf(pods, (pod) => pod.resources?.disk?.volumeUse),
    },
  };
}

// --- Counts ------------------------------------------------------------------

export interface Stats {
  products: number;
  apps: number;
  bundles: number;
  // Sets and standalone manifests: what the environment holds that no
  // product, app or bundle accounts for.
  others: number;
  workloads: number;
  pods: number;
  orphans: number;
  // Workloads with something wrong where they run: broken or dodgy. A version
  // that is merely behind or ahead does not count.
  wanting: number;
}

// What is on the tab. It counts what the tab's environments declare, not
// what a filter or a collapsed product leaves showing.
export function stats(table: Table): Stats {
  const result: Stats = { products: 0, apps: 0, bundles: 0, others: 0, workloads: 0, pods: 0, orphans: 0, wanting: 0 };
  table.groups.forEach((group) => {
    if (group.orphan) result.orphans += group.workloads.length;
    else if (group.kind === 'app') result.apps += 1;
    else if (group.kind === 'bundle') result.bundles += 1;
    else if (group.kind === 'product') result.products += 1;
    else result.others += 1;
    group.workloads.forEach((row) => {
      if (!group.orphan) result.workloads += 1;
      const troubled = row.cells.some((cell) => {
        const band = cell.state === 'data' ? table.statusBands[cell.status] : null;
        return band === 'broken' || band === 'dodgy';
      });
      if (troubled) result.wanting += 1;
      row.cells.forEach((cell) => {
        // Pods left behind by finished runs are not part of what is serving.
        if (cell.state === 'data') result.pods += cell.pods.filter((pod) => !pod.job).length;
      });
    });
  });
  return result;
}

// How many workload cells there are of each status, and of each empty state.
export function legendCounts(table: Table): Record<string, number> {
  const counts: Record<string, number> = {};
  table.groups.forEach((group) => {
    group.workloads.forEach((row) => {
      row.cells.forEach((cell) => {
        const key = cell.state === 'data' ? cell.status : cell.state;
        counts[key] = (counts[key] || 0) + 1;
      });
    });
  });
  return counts;
}
