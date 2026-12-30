// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Reads what one pod or one workload used over the stretch the time bar
// covers, for the graphs of use.
//
// One answer covers the stretch, whatever its length: the api gathers the
// readings of a long one into longer spans, so a narrower stretch is asked
// for afresh and comes back in finer detail. A stretch that ends at a moment
// is asked for with its end named, which lets the browser keep the answer.
// One that ends at now is read again as often as a new span's worth of
// readings can have come.

import { useEffect, useRef, useState } from 'react';
import { ApiError } from './client';
import type { DashboardClient } from './client';
import { subjectKey } from './usegraph';
import type { UseSubject } from './usegraph';
import type { Use } from './types';

export interface UseAsked {
  // What the use is of. Null asks for nothing.
  subject: UseSubject | null;
  // The stretch, in milliseconds.
  startMs: number;
  endMs: number;
  // Whether it ends at now, and so moves on.
  endsNow: boolean;
  // What the stretch is, however the clock moves: the same for as long as
  // it is the same window, or the whole of history.
  stretch: string;
  // Now.
  nowMs: number;
}

export interface UseRead {
  // What was last read of this subject. It may be of the stretch before
  // this one, while this one is being read: it is drawn where it falls.
  use: Use | null;
  // reading: asked, and not answered yet. none: there is no use to be had,
  // from an api or a client that has none to give. failed: the read failed.
  state: 'reading' | 'read' | 'none' | 'failed';
}

// The api gives a stretch in at most this many spans.
const MOST_SPANS = 480;
// A stretch that ends at now is read again once a span's worth of time has
// gone by, by the least of these that is no shorter than a span.
const AGAIN_AFTER_MS = [60000, 300000, 900000, 3600000];

function stamp(moment: number): string {
  return new Date(Math.round(moment / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// How often a stretch of this length that ends at now is worth reading again.
export function againAfter(spanMs: number): number {
  const span = spanMs / MOST_SPANS;
  for (let index = 0; index < AGAIN_AFTER_MS.length; index++) {
    if (AGAIN_AFTER_MS[index] >= span) return AGAIN_AFTER_MS[index];
  }
  return AGAIN_AFTER_MS[AGAIN_AFTER_MS.length - 1];
}

interface Held {
  subject: string;
  use: Use | null;
  state: UseRead['state'];
}

const NOTHING: UseRead = { use: null, state: 'reading' };

export function useUse(client: DashboardClient, asked: UseAsked): UseRead {
  const [held, setHeld] = useState<Held | null>(null);
  const latest = useRef(asked);
  latest.current = asked;

  const subject = asked.subject;
  const of = subject ? subjectKey(subject) : '';
  const turn = asked.endsNow ? Math.floor(asked.nowMs / againAfter(asked.endMs - asked.startMs)) : 0;
  const key = of + '|' + asked.stretch + '|' + turn;

  useEffect(() => {
    const now = latest.current;
    const about = now.subject;
    if (!about) return undefined;
    const window = { from: stamp(now.startMs), to: now.endsNow ? null : stamp(now.endMs) };
    const controller = new AbortController();
    const read = about.pod
      ? client.podUse && client.podUse(about.environment, about.pod, window, controller.signal)
      : client.workloadUse && client.workloadUse(about.environment, about.kind, about.name, window, controller.signal);
    if (!read) {
      setHeld({ subject: of, use: null, state: 'none' });
      return undefined;
    }
    setHeld((before) => (before && before.subject === of ? { ...before, state: 'reading' } : { subject: of, use: null, state: 'reading' }));
    read.then(
      (use) => {
        if (!controller.signal.aborted) setHeld({ subject: of, use, state: 'read' });
      },
      (error) => {
        if (controller.signal.aborted) return;
        // Not found: an api from before use could be asked for over time.
        const none = error instanceof ApiError && error.status === 404;
        setHeld((before) => ({ subject: of, use: before && before.subject === of ? before.use : null, state: none ? 'none' : 'failed' }));
      },
    );
    return () => controller.abort();
    // The stretch's own moments move with the clock, and are read as they
    // are when it is time to ask: the key says when that is.
  }, [client, key, of]);

  if (!subject || !held || held.subject !== of) return NOTHING;
  return { use: held.use, state: held.state };
}
