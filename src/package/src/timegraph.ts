// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The graph over the time bar: what it draws, worked out from the api's
// timeline of a tab. Its values are steps: each holds from its own moment
// until the next one's.

import type { Timeline, TimelineDeploy, TimelinePoint } from './types';

function samePoint(a: TimelinePoint, b: TimelinePoint): boolean {
  if (a.reporting !== b.reporting || a.pods !== b.pods) return false;
  if (a.priority.highest !== b.priority.highest || a.priority.sum !== b.priority.sum || a.priority.rows !== b.priority.rows) return false;
  const bands = Object.keys(a.bands);
  return bands.length === Object.keys(b.bands).length && bands.every((band) => a.bands[band] === b.bands[band]);
}

// When a deploy was: when it started, where its environment said, and
// otherwise when a report first showed it.
export function deployMs(deploy: TimelineDeploy): number {
  return Date.parse(deploy.startedAt || deploy.at);
}

function deployKey(deploy: TimelineDeploy): string {
  return deploy.environment + '|' + (deploy.startedAt || deploy.at);
}

// Two answers about the one tab made into one: the later carries on from
// where the earlier stopped. The later answer opens with how things stood at
// its start, which is a point only if that differs from the earlier's last.
// A deploy in both is the later's: it has been seen for longer.
export function joinTimelines(earlier: Timeline, later: Timeline): Timeline {
  const points = earlier.points.slice();
  later.points.forEach((point) => {
    if (!samePoint(points[points.length - 1], point)) points.push(point);
  });
  const deploys = earlier.deploys.slice();
  const places: Record<string, number> = {};
  deploys.forEach((deploy, index) => {
    places[deployKey(deploy)] = index;
  });
  later.deploys.forEach((deploy) => {
    const key = deployKey(deploy);
    if (places[key] === undefined) {
      places[key] = deploys.length;
      deploys.push(deploy);
    } else {
      deploys[places[key]] = deploy;
    }
  });
  return { ...later, from: earlier.from, points, deploys };
}

// The moments worth stepping to: each at which what the graph draws
// changed, and each deploy. Oldest first, and none twice. The first point is
// only where the timeline opens, not a change.
export function stepsOf(timeline: Timeline): number[] {
  const moments = timeline.points
    .slice(1)
    .map((point) => Date.parse(point.at))
    .concat(timeline.deploys.map(deployMs))
    .filter((moment) => !Number.isNaN(moment))
    .sort((a, b) => a - b);
  return moments.filter((moment, index) => index === 0 || moment !== moments[index - 1]);
}

// Two moments nearer than this are the same one, for stepping: what is
// shown is held to the second.
const SAME_MS = 1000;

// The change before a moment, or the one after it. Null when there is none
// that way.
export function stepFrom(steps: number[], moment: number, direction: -1 | 1): number | null {
  if (direction < 0) {
    for (let index = steps.length - 1; index >= 0; index--) {
      if (steps[index] <= moment - SAME_MS) return steps[index];
    }
    return null;
  }
  for (let index = 0; index < steps.length; index++) {
    if (steps[index] >= moment + SAME_MS) return steps[index];
  }
  return null;
}

// A timeline's points as columns of numbers, for drawing and for looking up.
export interface Series {
  times: number[];
  pods: number[];
  score: number[];
  reporting: number[];
}

export function seriesOf(timeline: Timeline): Series {
  return {
    times: timeline.points.map((point) => Date.parse(point.at)),
    pods: timeline.points.map((point) => point.pods),
    score: timeline.points.map((point) => point.priority.sum),
    reporting: timeline.points.map((point) => point.reporting),
  };
}

// Which point holds at a moment: the last at or before it. A moment before
// them all gets the first.
export function indexAt(times: number[], moment: number): number {
  let low = 0;
  let high = times.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (times[middle] <= moment) low = middle;
    else high = middle - 1;
  }
  return low;
}

// Where a value falls between the top and bottom of a strip so many units
// high, the least of the values at the bottom and the most at the top. With
// one value throughout, it runs along the middle, unless that value is
// nothing at all.
export function heightsOf(values: number[], top: number, bottom: number): number[] {
  const least = Math.min.apply(null, values);
  const most = Math.max.apply(null, values);
  // Nothing at all throughout is the floor, not the middle.
  if (most === least) return values.map(() => (most === 0 ? bottom : (top + bottom) / 2));
  return values.map((value) => bottom - ((value - least) / (most - least)) * (bottom - top));
}

// A score for drawing. Priorities are built in powers of the band factor, so
// that one broken cell outranks any amount of anything lesser: on a plain
// scale that is a flat line with a spike in it. By its order of magnitude,
// each band is a level, and nothing at all is the floor.
export function scoreLevel(score: number): number {
  return Math.log(1 + Math.max(0, score)) / Math.LN10;
}

function rounded(amount: number): number {
  return Math.round(amount * 100) / 100;
}

// The path of a line of steps: along to each next place, then up or down to
// its value, and from the last along to the end.
export function stepPath(xs: number[], ys: number[], end: number): string {
  if (xs.length === 0) return '';
  let path = 'M' + rounded(xs[0]) + ' ' + rounded(ys[0]);
  for (let index = 1; index < xs.length; index++) {
    path += 'H' + rounded(xs[index]) + 'V' + rounded(ys[index]);
  }
  return path + 'H' + rounded(end);
}

function deployEnded(deploy: TimelineDeploy): string {
  if (deploy.state === 'failed') return ', failed';
  if (deploy.state === 'interrupted') return ', interrupted';
  if (deploy.state === 'deploying') return ', not finished';
  return '';
}

// What a deploy is said to have been, where there is room: which
// environment, the version on each side, and how it ended if not well.
export function deploySaid(deploy: TimelineDeploy, name: string): string {
  const version = deploy.version || {};
  let said = name + ' deploy';
  if (version.from && version.to) said += ' ' + version.from + ' to ' + version.to;
  else if (version.to) said += ' to ' + version.to;
  else if (version.from) said += ' from ' + version.from;
  return said + deployEnded(deploy);
}

// The same in as few words as will do: the environment and the version it
// was deployed to. A name can be long, and the version is what is wanted.
export function deployInShort(deploy: TimelineDeploy, name: string): string {
  const to = deploy.version && deploy.version.to;
  return name + (to ? ' ' + to : ' deploy') + deployEnded(deploy);
}

// The nearest of some places to one place, if any is within reach of it.
// Null when none is.
export function nearestPlace(places: number[], place: number, reach: number): number | null {
  let best: number | null = null;
  places.forEach((candidate, index) => {
    const distance = Math.abs(candidate - place);
    if (distance <= reach && (best === null || distance < Math.abs(places[best] - place))) best = index;
  });
  return best;
}
