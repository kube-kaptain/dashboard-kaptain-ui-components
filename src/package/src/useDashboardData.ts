// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Reads what is shown from the api, and reads it again every so often while
// the moment shown is now.

import { useEffect, useRef, useState } from 'react';
import { NetworkError, SignedOutError } from './client';
import type { DashboardClient } from './client';
import type { Grid, HistorySpan, Overview } from './types';

export interface DashboardData {
  overview: Overview | null;
  // How far back there is anything to show, as last heard. Null until it
  // has been. It is of now whatever moment is shown, so it does not come
  // and go with the overview.
  history: HistorySpan | null;
  grid: Grid | null;
  // The tab the grid is of. While it differs from the tab asked for, the
  // grid is the previous tab's and should not be shown as this one's.
  gridTab: string;
  // The grid of the environment on the "Only" tab, read for the dot on it
  // while another tab is showing.
  oneGrid: Grid | null;
  oneEnvironment: string;
  error: string | null;
  // What a reader might look at themselves, said under the error. It goes
  // with the error it was set with, and means nothing once that has cleared.
  hint: string | null;
  // The sign-in in front of the api has run out. Nothing is read again
  // until the page is loaded afresh, or something else is asked for.
  signedOut: boolean;
}

export interface DashboardQuery {
  // pipeline:<id> or environment:<name>. Empty until the overview says what
  // there is.
  tab: string;
  at: string | null;
  strategy: string | null;
  oneEnvironment: string | null;
  pollSeconds: number;
}

// What to say of a read that failed. Where the read will be made again, it
// says so, and how often.
export function failureSaid(error: unknown, asked: { at: string | null; pollSeconds: number }): string {
  const said = error instanceof Error ? error.message : String(error);
  const again = asked.at === null && asked.pollSeconds > 0;
  if (!again) return said;
  return said + (/[.!?]$/.test(said) ? '' : '.') + ' Trying again every ' + asked.pollSeconds + 's.';
}

// What the reader might look at themselves, where there is something.
export function failureHint(error: unknown): string | null {
  if (error instanceof NetworkError) {
    return 'Check your connection. WiFi turned off? Cheap ISP router crashed? Gardener cut the fibre line?';
  }
  return null;
}

// How far history goes, for an overview just read. One of now says. One of
// a past moment does not, and it is asked for by itself: from an api that
// cannot say, or a client that cannot ask, there is nothing, and what was
// last known stands. Never fails: the span is not worth an error.
export function spanFor(client: DashboardClient, overview: Overview, signal?: AbortSignal): Promise<HistorySpan | null> {
  if (overview.history) return Promise.resolve(overview.history);
  if (!client.history) return Promise.resolve(null);
  return client.history(signal).then(
    (said) => (said.earliest ? { earliest: said.earliest, latest: said.latest } : { latest: said.latest }),
    () => null,
  );
}

function gridOf(client: DashboardClient, tab: string, query: DashboardQuery, signal: AbortSignal): Promise<Grid> {
  const moment = { at: query.at, strategy: query.strategy };
  if (tab.indexOf('environment:') === 0) return client.environmentGrid(tab.slice(12), moment, signal);
  return client.pipelineGrid(tab.replace(/^pipeline:/, ''), moment, signal);
}

export function useDashboardData(client: DashboardClient, query: DashboardQuery): DashboardData {
  const [data, setData] = useState<DashboardData>({
    overview: null,
    history: null,
    grid: null,
    gridTab: '',
    oneGrid: null,
    oneEnvironment: '',
    error: null,
    hint: null,
    signedOut: false,
  });
  const [tick, setTick] = useState(0);
  const { tab, at, strategy, oneEnvironment, pollSeconds } = query;
  const latest = useRef(query);
  latest.current = query;

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: number | null = null;

    async function read() {
      const asked = latest.current;
      const moment = { at: asked.at, strategy: asked.strategy };
      try {
        const overview = await client.overview(moment, signal);
        if (signal.aborted) return;
        setData((previous) => ({
          ...previous,
          overview,
          history: overview.history || previous.history,
          error: null,
          signedOut: false,
        }));
        // Where the overview does not say how far history goes, that is
        // asked for alongside the grids, and waited on by nothing.
        if (!overview.history) {
          spanFor(client, overview, signal).then((heard) => {
            if (heard && !signal.aborted) setData((previous) => ({ ...previous, history: heard }));
          });
        }
        if (asked.tab) {
          // Until one is chosen, the "Only" tab offers the first environment.
          const known = overview.environments.map((environment) => environment.name);
          const one = asked.oneEnvironment && known.indexOf(asked.oneEnvironment) >= 0 ? asked.oneEnvironment : known[0];
          const oneTab = one ? 'environment:' + one : '';
          const [grid, oneGrid] = await Promise.all([
            gridOf(client, asked.tab, asked, signal),
            // A failure to read the other tab's dot is not worth an error.
            oneTab && oneTab !== asked.tab ? gridOf(client, oneTab, asked, signal).catch(() => null) : Promise.resolve(null),
          ]);
          if (signal.aborted) return;
          setData((previous) => ({
            ...previous,
            grid,
            gridTab: asked.tab,
            oneGrid: oneTab === asked.tab ? grid : oneGrid,
            oneEnvironment: one || '',
            error: null,
          }));
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof SignedOutError) {
          // Reading again would only be turned away again, and where the
          // answer is a redirect, each one leaves more cookies behind.
          setData((previous) => ({ ...previous, error: null, signedOut: true }));
          return;
        }
        setData((previous) => ({ ...previous, error: failureSaid(error, asked), hint: failureHint(error) }));
      }
      // Now moves on, so it is read again. A moment in the past stays as it was.
      if (!signal.aborted && asked.at === null && asked.pollSeconds > 0) {
        timer = window.setTimeout(() => setTick((count) => count + 1), asked.pollSeconds * 1000);
      }
    }

    read();
    return () => {
      controller.abort();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [client, tab, at, strategy, oneEnvironment, pollSeconds, tick]);

  return data;
}
