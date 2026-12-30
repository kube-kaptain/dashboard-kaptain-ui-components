// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Reads a tab's timeline over the whole of history for the graph over the
// time bar: all of it once, then only what has happened since, every minute.
// History does not change once written, so what has been read stays.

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

function timelineOf(client: DashboardClient, tab: string, from: string, strategy: string | null, signal: AbortSignal): Promise<Timeline> | null {
  const window = { from, strategy };
  if (tab.indexOf('environment:') === 0) {
    return client.environmentTimeline ? client.environmentTimeline(tab.slice(12), window, signal) : null;
  }
  return client.pipelineTimeline ? client.pipelineTimeline(tab.replace(/^pipeline:/, ''), window, signal) : null;
}

// From a moment to now, following each answer that stops short to the next.
// Joined to what was read before, if anything was. Null from a client that
// has no timeline to give.
async function readOn(
  client: DashboardClient,
  tab: string,
  from: string,
  strategy: string | null,
  before: Timeline | null,
  signal: AbortSignal,
): Promise<Timeline | null> {
  let whole = before;
  let start = from;
  for (let answers = 0; answers < MOST_ANSWERS; answers++) {
    const asked = timelineOf(client, tab, start, strategy, signal);
    if (asked === null) return null;
    const part = await asked;
    whole = whole ? joinTimelines(whole, part) : part;
    if (!part.next) break;
    start = part.next;
  }
  return whole;
}

interface Held {
  key: string;
  timeline: Timeline;
}

// Null until it has been read, and for as long as it cannot be: an api
// from before there were timelines, or a host's client without them.
export function useTimeline(client: DashboardClient, query: TimelineQuery): Timeline | null {
  const [held, setHeld] = useState<Held | null>(null);
  const latest = useRef({ held, earliest: query.earliest });
  latest.current = { held, earliest: query.earliest };
  // A tab the api has said it has no timeline for is not asked about again.
  const none = useRef<Record<string, boolean>>({});

  const { tab, strategy } = query;
  const key = tab + '|' + (strategy || '');
  const known = query.earliest !== null;
  const minute = Math.floor(query.latestMs / 60000);

  // A read of another tab, or by another client, is given up. One of this
  // tab is left to finish however many minutes go by: a long history takes
  // a while to read the first time.
  const reading = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      if (reading.current) reading.current.abort();
      reading.current = null;
    },
    [client, key],
  );

  useEffect(() => {
    const earliest = latest.current.earliest;
    if (!tab || earliest === null || none.current[key] || reading.current) return;
    const had = latest.current.held && latest.current.held.key === key ? latest.current.held.timeline : null;
    const from = had ? had.next || had.to : earliest;
    const controller = new AbortController();
    reading.current = controller;
    const finished = () => {
      if (reading.current === controller) reading.current = null;
    };
    readOn(client, tab, from, strategy, had, controller.signal).then(
      (timeline) => {
        finished();
        if (controller.signal.aborted) return;
        if (timeline === null) none.current[key] = true;
        else setHeld({ key, timeline });
      },
      (error) => {
        finished();
        if (controller.signal.aborted) return;
        // Not found, or not understood, with nothing read yet: this api has
        // no timelines. Anything else is tried again with the next minute.
        if (had === null && error instanceof ApiError && (error.status === 404 || error.status === 400)) none.current[key] = true;
      },
    );
  }, [client, tab, strategy, key, known, minute]);

  return held && held.key === key ? held.timeline : null;
}
