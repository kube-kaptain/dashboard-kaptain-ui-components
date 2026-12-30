// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The graphs of what a pod or a workload used over time: what they draw,
// worked out from the api's use document. Use is readings, joined by a line
// that breaks where nothing was read. Requests and limits are steps: each
// holds from its own moment until the next one's, flat between.

import type { Row } from './table';
import type { Use } from './types';
import type { Selection } from './view';

// What is measured: CPU, memory, ephemeral storage, and the volumes of the
// volume claims.
export type Measure = 'cpu' | 'memory' | 'disk' | 'volume';

// What the use is asked of: one pod of an environment, or one workload.
export interface UseSubject {
  environment: string;
  // The workload's kind and name, as its row has them.
  kind: string;
  name: string;
  // The pod's name, where it is one pod of the workload and not all of it.
  pod: string | null;
}

// What use can be asked of for what is selected: a workload, or one of its
// pods. Not a product: the api has no use of one to give.
export function subjectOf(selection: Selection | null, row: Row | undefined): UseSubject | null {
  if (!selection || selection.level !== 'workload' || !row) return null;
  return { environment: selection.environment, kind: row.kind, name: row.name, pod: selection.pod };
}

export function subjectKey(subject: UseSubject): string {
  return [subject.environment, subject.kind, subject.name, subject.pod || ''].join('|');
}

export interface UsePoint {
  ms: number;
  average: number;
  highest: number;
}

// One measure's readings, as runs with no gap in them. Samples further
// apart than the span each stands for have nothing read between them, and a
// run ends there. A sample that has none of this measure is such a gap.
export function runsOf(use: Use, measure: Measure): UsePoint[][] {
  const reach = use.periodSeconds * 1000 * 1.5;
  const runs: UsePoint[][] = [];
  let run: UsePoint[] = [];
  use.samples.forEach((sample) => {
    const used = sample[measure];
    if (!used) return;
    const ms = Date.parse(sample.at);
    if (run.length > 0 && ms - run[run.length - 1].ms > reach) {
      runs.push(run);
      run = [];
    }
    run.push({ ms, average: used.average, highest: used.highest });
  });
  if (run.length > 0) runs.push(run);
  return runs;
}

// A request and a limit from one moment until the next step's. Null where
// there is none: it was not set, or the pod or workload was not there.
export interface BoundStep {
  ms: number;
  request: number | null;
  limit: number | null;
}

// One measure's requests and limits as steps. A volume has one figure, its
// size, which stands where a limit would.
export function boundsOf(use: Use, measure: Measure): BoundStep[] {
  return use.bounds.map((bound) => {
    const ms = Date.parse(bound.at);
    if (bound.pods === 0) return { ms, request: null, limit: null };
    if (measure === 'volume') return { ms, request: null, limit: bound.volume ? bound.volume.size : null };
    const set = bound[measure];
    return {
      ms,
      request: set && set.request !== undefined ? set.request : null,
      limit: set && set.limit !== undefined ? set.limit : null,
    };
  });
}

// Whether a measure has anything at all to draw: a reading, or a figure set.
export function hasAny(use: Use, measure: Measure): boolean {
  return runsOf(use, measure).length > 0 || boundsOf(use, measure).some((step) => step.request !== null || step.limit !== null);
}

// The reading that held at a moment: the last made at or before it, if the
// moment is still within the span that reading stands for. Failing that,
// the first after it, if that is no more than a span away: at the very
// start of a stretch the reading before is not there to be had, and the one
// that follows is as near as any. Null in a gap.
export function readingAt(runs: UsePoint[][], moment: number, periodSeconds: number): UsePoint | null {
  const period = periodSeconds * 1000;
  let before: UsePoint | null = null;
  let after: UsePoint | null = null;
  for (let run = 0; run < runs.length; run++) {
    for (let index = 0; index < runs[run].length; index++) {
      const point = runs[run][index];
      if (point.ms <= moment) before = point;
      else if (after === null) after = point;
    }
  }
  if (before !== null && moment - before.ms < period * 1.5) return before;
  if (after !== null && after.ms - moment <= period) return after;
  return null;
}

// The step that held at a moment: the last at or before it. Null before
// them all.
export function boundAt(steps: BoundStep[], moment: number): BoundStep | null {
  let found: BoundStep | null = null;
  for (let index = 0; index < steps.length; index++) {
    if (steps[index].ms <= moment) found = steps[index];
  }
  return found;
}

// The most there is to fit on a graph between two moments: the highest
// reading, and any request or limit in force. Nothing at all gives none.
export function mostOf(runs: UsePoint[][], steps: BoundStep[], fromMs: number, toMs: number): number {
  let most = 0;
  runs.forEach((run) => {
    run.forEach((point) => {
      if (point.ms >= fromMs && point.ms <= toMs) most = Math.max(most, point.highest);
    });
  });
  steps.forEach((step, index) => {
    const until = index + 1 < steps.length ? steps[index + 1].ms : toMs;
    if (until < fromMs || step.ms > toMs) return;
    most = Math.max(most, step.request || 0, step.limit || 0);
  });
  return most;
}

function rounded(amount: number): number {
  return Math.round(amount * 100) / 100;
}

// The path of a line through a run's points, each given as where it falls
// across and how high. One point by itself is drawn as a dot's worth.
export function linePath(xs: number[], ys: number[]): string {
  if (xs.length === 0) return '';
  if (xs.length === 1) return 'M' + rounded(xs[0]) + ' ' + rounded(ys[0]) + 'h0.01';
  let path = '';
  for (let index = 0; index < xs.length; index++) {
    path += (index === 0 ? 'M' : 'L') + rounded(xs[index]) + ' ' + rounded(ys[index]);
  }
  return path;
}

// The path of a line of steps that may have holes in it: flat from each
// place to the next, straight up or down where one value follows another,
// and nothing where there is no value. The last runs to the end.
export function levelPath(xs: number[], ys: (number | null)[], end: number): string {
  let path = '';
  let drawing = false;
  for (let index = 0; index < xs.length; index++) {
    const y = ys[index];
    const until = index + 1 < xs.length ? xs[index + 1] : end;
    if (y === null) {
      drawing = false;
      continue;
    }
    path += (drawing ? 'V' : 'M' + rounded(xs[index]) + ' ') + rounded(y) + 'H' + rounded(until);
    drawing = true;
  }
  return path;
}
