// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The documents the dashboard api answers with, as spec-dashboard-kaptain-api
// describes them. These follow the schemas by hand: a field added there is
// added here.

export type Status =
  | 'orphan'
  | 'missing'
  | 'down'
  | 'not-reachable'
  | 'unsettled'
  | 'environment-skipped'
  | 'upgrade-available'
  | 'healthy';

export type EnvironmentState = 'reporting' | 'out-of-date' | 'no-data';

// --- Overview ----------------------------------------------------------------

export interface OverviewStrategy {
  id: string;
  displayName: string;
  description?: string;
  default?: boolean;
}

export interface OverviewEnvironment {
  name: string;
  displayName: string;
  cluster: string;
  // What the cluster is within, if the config says: an account, a project.
  clusterParent?: string;
  state: EnvironmentState;
  version?: string;
  deploying?: boolean;
  lastReportAt?: string;
}

export interface OverviewPipeline {
  id: string;
  displayName: string;
  description?: string;
  ordered: boolean;
  environments: string[];
  worstStatus: Status;
  workloads: number;
}

// How far back there is anything to show: the oldest moment any environment
// still has data for, left out if none has reported, and now by the api's
// clock.
export interface HistorySpan {
  earliest?: string;
  latest: string;
}

export interface Overview {
  apiVersion: string;
  at: string;
  // Only in an overview of now. One of a moment that was asked for leaves
  // it out: it is not of that moment, and is asked for by itself.
  history?: HistorySpan;
  strategy: string;
  strategies: OverviewStrategy[];
  statuses: { id: Status; band: string }[];
  environments: OverviewEnvironment[];
  pipelines: OverviewPipeline[];
}

// History asked for by itself.
export interface HistoryDocument extends HistorySpan {
  apiVersion: string;
}

// --- Grid --------------------------------------------------------------------

export interface GridStrategy {
  id: string;
  displayName: string;
  description?: string;
  bandFactor: number;
  // Least severe first, each with its weight.
  bands: { id: string; weight: number }[];
}

export interface GridColumn {
  environment: string;
  displayName: string;
  cluster: string;
  // What the cluster is within, if the config says: an account, a project.
  clusterParent?: string;
  state: EnvironmentState;
  version?: string;
  lastReportAt?: string;
  // When the use given for its pods was read, and whether that is the
  // reading that held at the moment shown. Both or neither.
  useReadAt?: string;
  useIsCurrent?: boolean;
  deploy?: {
    state?: 'deploying' | 'stable' | 'failed' | 'interrupted';
    version?: string;
    phase?: string;
    startedAt?: string;
    finishedVersion?: string;
    finishedAt?: string;
  };
  positionWeight: number;
}

export interface Relation {
  status: 'environment-skipped' | 'upgrade-available';
  environment: string;
  version: string;
}

export interface UnitCell {
  status: Status;
  also?: Status[];
  version?: string;
  relation?: Relation;
  workloads: { total: number; healthy: number };
}

export interface Resource {
  request?: number;
  limit?: number;
  use?: number;
}

// How the run before a pod's most recent restart ended.
export interface LastRestart {
  container: string;
  reason?: string;
  exitCode: number;
  signal?: number;
  startedAt?: string;
  finishedAt?: string;
  message?: string;
}

export interface Pod {
  name: string;
  status: 'orphan' | 'down' | 'unsettled' | 'healthy' | 'stopping';
  phase: 'Pending' | 'Running' | 'Succeeded' | 'Failed' | 'Unknown';
  reason?: string;
  ready: boolean;
  terminating?: boolean;
  current?: boolean;
  restarts: number;
  lastRestartAt?: string;
  lastRestart?: LastRestart;
  startedAt?: string;
  finishedAt?: string;
  version?: string;
  job?: string;
  resources?: {
    cpu?: Resource;
    memory?: Resource;
    // Request, limit and use are ephemeral storage. Volume and its use are
    // the pod's volume claims.
    disk?: { request?: number; limit?: number; use?: number; volume?: number; volumeUse?: number };
  };
}

export type PortResult = 'connected' | 'refused' | 'timed-out' | 'not-tested' | 'excluded';

export interface ServiceResult {
  name: string;
  ports: { port: number; name?: string; result: PortResult }[];
}

export interface WorkloadCell {
  status: Status;
  also?: Status[];
  version?: string;
  relation?: Relation;
  replicas?: { desired: number; ready: number };
  rolling?: boolean;
  restarts?: number;
  runs?: { completed: number; failed: number; running: number; retrying?: boolean };
  services?: ServiceResult[];
  pods: Pod[];
}

export type WorkloadKind = 'Deployment' | 'StatefulSet' | 'DaemonSet' | 'ReplicaSet' | 'Job' | 'CronJob' | 'Pod';

export interface Workload {
  id: string;
  kind: WorkloadKind;
  name: string;
  path?: string;
  project?: string;
  priority: number;
  priorityParts?: Record<string, number>;
  cells: Record<string, WorkloadCell>;
}

export type UnitKind = 'product' | 'app' | 'bundle' | 'set' | 'standalone' | 'orphan-set';

export interface Unit {
  id: string;
  kind: UnitKind;
  name: string;
  fullName?: string;
  priority: number;
  priorityParts?: Record<string, number>;
  cells: Record<string, UnitCell>;
  workloads: Workload[];
}

export interface Grid {
  apiVersion: string;
  at: string;
  scope: {
    kind: 'pipeline' | 'environment';
    id: string;
    displayName: string;
    description?: string;
    ordered: boolean;
  };
  strategy: GridStrategy;
  columns: GridColumn[];
  units: Unit[];
}

// --- Timeline ----------------------------------------------------------------

// How a tab stood from one moment until the next point's.
export interface TimelinePoint {
  at: string;
  reporting: number;
  pods: number;
  priority: { highest: number; sum: number; rows: number };
  // For each band with anything in it, how many unit cells were in it.
  bands: Record<string, number>;
}

export interface TimelineDeploy {
  environment: string;
  at: string;
  state?: 'deploying' | 'stable' | 'failed' | 'interrupted';
  version?: { from?: string; to?: string };
  startedAt?: string;
  finishedAt?: string;
}

export interface Timeline {
  apiVersion: string;
  from: string;
  to: string;
  scope: Grid['scope'];
  strategy: GridStrategy;
  environments: string[];
  // Where the answer stops, if short of the window's end.
  next?: string;
  points: TimelinePoint[];
  deploys: TimelineDeploy[];
}

// --- Use ---------------------------------------------------------------------

// What was read over one span: the average of the readings in it, and the
// highest of them.
export interface Used {
  average: number;
  highest: number;
}

export interface UseSample {
  // When the span began.
  at: string;
  // For a workload, how many pods the figures are summed over.
  pods?: number;
  // In millicores.
  cpu?: Used;
  // The rest in bytes.
  memory?: Used;
  // Ephemeral storage.
  disk?: Used;
  // The volumes of the volume claims.
  volume?: Used;
}

export interface RequestAndLimit {
  request?: number;
  limit?: number;
}

// The requests and limits from one moment until the next bound's.
export interface UseBound {
  at: string;
  // None means the pod or the workload was not there from this moment.
  pods: number;
  cpu?: RequestAndLimit;
  memory?: RequestAndLimit;
  disk?: RequestAndLimit;
  volume?: { size: number };
}

export interface Use {
  apiVersion: string;
  from: string;
  to: string;
  environment: string;
  subject: { kind: 'pod' | 'workload'; name: string; workloadKind?: WorkloadKind };
  // The span of time each sample stands for. Samples further apart than
  // this have nothing read between them.
  periodSeconds: number;
  samples: UseSample[];
  bounds: UseBound[];
}

// The api's config, as it serves it back. Only shown, never interpreted, so
// its shape is left open.
export type Config = Record<string, unknown>;
