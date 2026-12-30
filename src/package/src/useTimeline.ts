// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Reads a tab's timeline over the whole of history for the graph over the
// time bar: all of it once, then only what has happened since, every minute.
// History does not change once written, so what has been read stays.
//
// The whole is asked for a day at a time, each day as a window with its end
// named. An answer about a window that has ended never changes, and the api
// lets a browser keep it: so on the next visit only today is worked out, and
// every day before it is the browser's own copy.

import { useEffect, useRef, useState } from 'react';
import { ApiError } from './client';
import type { DashboardClient } from './client';
import { joinTimelines } from './timegraph';
import type { Timeline } from './types';

export interface TimelineQuery {
  // pipeline:<id> or environment:<name>. Empty until one is chosen.
  tab: string;
  strategy: string | null;
  // Where history starts. Null until the overview has said.
  earliest: string | null;
  // The latest moment there is, which moves on as now does.
  latestMs: number;
}

// An answer stops short of a long window's end and says where to carry on
// from. This many answers is as far as one read follows that.
const MOST_ANSWERS = 40;

// How many days are asked for at a time.
const DAYS_AT_ONCE = 4;

// How long after a read fails it is tried again.
const AGAIN_AFTER_MS = 15000;

const DAY_MS = 86400000;

// A stretch to ask about. With no end it runs up to now.
export interface Stretch {
  from: string;
  to: string | null;
}

function stamp(moment: number): string {
  return new Date(moment).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// History cut at each midnight, UTC: from where it starts to the end of
// that day, then each whole day, then today so far, which has no end. Days
// are the same for everyone who looks, so they are asked for under the same
// address each time, and that is what lets them be kept.
export function daysOver(earliest: string, nowMs: number): Stretch[] {
  const start = Date.parse(earliest);
  if (Number.isNaN(start)) return [{ from: earliest, to: null }];
  const days: Stretch[] = [];
  let from = start;
  let said = earliest;
  for (;;) {
    const end = (Math.floor(from / DAY_MS) + 1) * DAY_MS;
    if (end >= nowMs) {
      days.push({ from: said, to: null });
      return days;
    }
    days.push({ from: said, to: stamp(end) });
    from = end;
    said = stamp(end);
  }
}

function timelineOf(client: DashboardClient, tab: string, stretch: Stretch, strategy: string | null, signal?: AbortSignal): Promise<Timeline> | null {
  const window = { from: stretch.from, to: stretch.to, strategy };
  if (tab.indexOf('environment:') === 0) {
    return client.environmentTimeline ? client.environmentTimeline(tab.slice(12), window, signal) : null;
  }
  return client.pipelineTimeline ? client.pipelineTimeline(tab.replace(/^pipeline:/, ''), window, signal) : null;
}

// One stretch, following each answer that stops short to the next. Joined
// to what was read before, if anything was. Null from a client that has no
// timeline to give.
async function readOn(
  client: DashboardClient,
  tab: string,
  stretch: Stretch,
  strategy: string | null,
  before: Timeline | null,
  signal?: AbortSignal,
): Promise<Timeline | null> {
  let whole = before;
  let start = stretch.from;
  for (let answers = 0; answers < MOST_ANSWERS; answers++) {
    const asked = timelineOf(client, tab, { from: start, to: stretch.to }, strategy, signal);
    if (asked === null) return null;
    const part = await asked;
    whole = whole ? joinTimelines(whole, part) : part;
    if (!part.next) break;
    start = part.next;
  }
  return whole;
}

// The whole of history from where it starts, a day at a time and a few days
// at once, made into one. Null from a client that has no timeline to give.
export async function readHistory(
  client: DashboardClient,
  tab: string,
  earliest: string,
  nowMs: number,
  strategy: string | null,
  signal?: AbortSignal,
): Promise<Timeline | null> {
  const days = daysOver(earliest, nowMs);
  const read: (Timeline | null)[] = days.map(() => null);
  let next = 0;
  let stopped = false;
  // Each takes the next day not yet taken, until there are none or one of
  // them finds there is nothing to be had.
  async function take(): Promise<void> {
    while (!stopped && next < days.length) {
      const index = next++;
      try {
        read[index] = await readOn(client, tab, days[index], strategy, null, signal);
      } catch (error) {
        stopped = true;
        throw error;
      }
      if (read[index] === null) stopped = true;
    }
  }
  const takers: Promise<void>[] = [];
  for (let taker = 0; taker < Math.min(DAYS_AT_ONCE, days.length); taker++) takers.push(take());
  await Promise.all(takers);

  let whole: Timeline | null = null;
  for (let index = 0; index < read.length; index++) {
    const day = read[index];
    if (day === null) return null;
    whole = whole ? joinTimelines(whole, day) : day;
  }
  return whole;
}

interface Held {
  key: string;
  timeline: Timeline;
}

export interface TimelineRead {
  // Null until it has been read, and for as long as it cannot be.
  timeline: Timeline | null;
  // There is none to be had: an api from before there were timelines, or a
  // host's client without them. Until that is known, one is on its way.
  none: boolean;
}

export function useTimeline(client: DashboardClient, query: TimelineQuery): TimelineRead {
  const [held, setHeld] = useState<Held | null>(null);
  const latest = useRef({ held, earliest: query.earliest, nowMs: query.latestMs });
  latest.current = { held, earliest: query.earliest, nowMs: query.latestMs };
  // A tab the api has said it has no timeline for is not asked about again.
  // Kept twice: to be read as it stands by what asks, and to draw by.
  const none = useRef<Record<string, boolean>>({});
  const [gone, setGone] = useState<Record<string, boolean>>({});
  const noneFor = (which: string) => {
    none.current[which] = true;
    setGone((before) => (before[which] ? before : { ...before, [which]: true }));
  };

  const { tab, strategy } = query;
  const key = tab + '|' + (strategy || '');
  const known = query.earliest !== null;
  const minute = Math.floor(query.latestMs / 60000);

  // A read that failed is tried again before long, whatever else happens.
  // The minute going by is not enough to rely on: with a moment held, now is
  // not read again, and no minute goes by here.
  const [again, setAgain] = useState(0);
  const retry = useRef<number | null>(null);

  // A read of another tab, or by another client, is given up. One of this
  // tab is left to finish however many minutes go by: a long history takes
  // a while to read the first time.
  const reading = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      if (reading.current) reading.current.abort();
      reading.current = null;
      if (retry.current !== null) window.clearTimeout(retry.current);
      retry.current = null;
    },
    [client, key],
  );

  useEffect(() => {
    const earliest = latest.current.earliest;
    if (!tab || earliest === null || none.current[key] || reading.current) return;
    const had = latest.current.held && latest.current.held.key === key ? latest.current.held.timeline : null;
    const controller = new AbortController();
    reading.current = controller;
    const finished = () => {
      if (reading.current === controller) reading.current = null;
    };
    // With nothing read yet, the whole of history. After that, only on from
    // where the last read ended, up to now.
    const read = had
      ? readOn(client, tab, { from: had.next || had.to, to: null }, strategy, had, controller.signal)
      : readHistory(client, tab, earliest, latest.current.nowMs, strategy, controller.signal);
    read.then(
      (timeline) => {
        finished();
        if (controller.signal.aborted) return;
        if (timeline === null) noneFor(key);
        else setHeld({ key, timeline });
      },
      (error) => {
        finished();
        if (controller.signal.aborted) return;
        // Not found, or not understood, with nothing read yet: this api has
        // no timelines. Anything else is tried again before long.
        if (had === null && error instanceof ApiError && (error.status === 404 || error.status === 400)) {
          noneFor(key);
          return;
        }
        if (retry.current !== null) window.clearTimeout(retry.current);
        retry.current = window.setTimeout(() => {
          retry.current = null;
          setAgain((count) => count + 1);
        }, AGAIN_AFTER_MS);
      },
    );
  }, [client, tab, strategy, key, known, minute, again]);

  return { timeline: held && held.key === key ? held.timeline : null, none: !!gone[key] };
}

// A timeline with nothing in it, for the graph over the time bar to draw
// until the real one has been read: no pods and no score throughout, and no
// deploys. The graph then has its room from the first, and is drawn into.
export function emptyTimeline(from: string, to: string): Timeline {
  return {
    apiVersion: '',
    from,
    to,
    scope: { kind: 'pipeline', id: '', displayName: '', ordered: false },
    strategy: { id: '', displayName: '', bandFactor: 10, bands: [] },
    environments: [],
    points: [{ at: from, reporting: 0, pods: 0, priority: { highest: 0, sum: 0, rows: 0 }, bands: {} }],
    deploys: [],
  };
}
