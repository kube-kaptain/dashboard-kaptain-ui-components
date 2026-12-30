// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The dashboard api, as far as a UI uses it: six documents, all read.

import type { Config, Grid, HistoryDocument, Overview, Timeline, Use } from './types';

export interface Moment {
  // The moment to show, as an RFC 3339 time. Left out, it is now.
  at?: string | null;
  // The id of the priority rule. Left out, it is the api's default.
  strategy?: string | null;
}

export interface TimeWindow {
  // The start of the window, as an RFC 3339 time.
  from: string;
  // Its end. Left out, it is now.
  to?: string | null;
  // The id of the priority rule. Left out, it is the api's default.
  strategy?: string | null;
}

export interface DashboardClient {
  overview(moment?: Moment, signal?: AbortSignal): Promise<Overview>;
  pipelineGrid(pipeline: string, moment?: Moment, signal?: AbortSignal): Promise<Grid>;
  environmentGrid(environment: string, moment?: Moment, signal?: AbortSignal): Promise<Grid>;
  config(signal?: AbortSignal): Promise<Config>;
  // How far back there is anything to show, as it is now. An overview of a
  // past moment does not say. A host's own client may leave this out, and
  // the time bar then keeps the span it last knew.
  history?(signal?: AbortSignal): Promise<HistoryDocument>;
  // A tab over a window. A host's own client may leave these out, and the
  // graph over the time bar is then not drawn.
  pipelineTimeline?(pipeline: string, window: TimeWindow, signal?: AbortSignal): Promise<Timeline>;
  environmentTimeline?(environment: string, window: TimeWindow, signal?: AbortSignal): Promise<Timeline>;
  // What one pod, or one workload, of an environment used over a window. A
  // window's rule is nothing to these. A host's own client may leave them
  // out, and the graphs of use then say there is nothing to draw.
  podUse?(environment: string, pod: string, window: TimeWindow, signal?: AbortSignal): Promise<Use>;
  workloadUse?(environment: string, kind: string, name: string, window: TimeWindow, signal?: AbortSignal): Promise<Use>;
}

export type Fetch = (
  input: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string>; redirect?: 'manual' },
) => Promise<Response>;

// A request the api answered with something other than success.
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// Whatever stands in front of the api has stopped letting the reader in:
// the sign-in has run out. It says so with a 401, or by sending the request
// to its sign-in page. The api itself never answers with a redirect, so one
// can only be that, and it is never followed: a sign-in page is for a
// person, and following it gets a script nowhere.
export class SignedOutError extends Error {
  constructor() {
    super('Signed out. Reload the page to sign in again.');
    this.name = 'SignedOutError';
  }
}

// The request got no answer at all: no network, a name that does not
// resolve, a connection refused. A browser says only that the fetch failed,
// each in its own words.
export class NetworkError extends Error {
  constructor() {
    super('Network error when attempting to read from the API.');
    this.name = 'NetworkError';
  }
}

function saysSignedOut(response: Response): boolean {
  // A redirect that was not followed comes back in a browser as an opaque
  // answer with no status, and elsewhere as the redirect itself.
  return response.type === 'opaqueredirect' || response.status === 401 || (response.status >= 300 && response.status < 400);
}

function query(moment?: Moment): string {
  const parts: string[] = [];
  if (moment && moment.at) parts.push('at=' + encodeURIComponent(moment.at));
  if (moment && moment.strategy) parts.push('strategy=' + encodeURIComponent(moment.strategy));
  return parts.length > 0 ? '?' + parts.join('&') : '';
}

function windowQuery(window: TimeWindow): string {
  const parts = ['from=' + encodeURIComponent(window.from)];
  if (window.to) parts.push('to=' + encodeURIComponent(window.to));
  if (window.strategy) parts.push('strategy=' + encodeURIComponent(window.strategy));
  return '?' + parts.join('&');
}

// baseUrl is whatever comes before /api: empty when the api is served from
// the page's own origin, or the address of a proxy in front of it. fetchImpl
// is for hosts that add their own credentials to a request.
export function createClient(baseUrl: string = '', fetchImpl?: Fetch): DashboardClient {
  const root = baseUrl.replace(/\/+$/, '') + '/api/v1';
  const doFetch: Fetch = fetchImpl || ((input, init) => fetch(input, init));

  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    let response: Response;
    try {
      response = await doFetch(root + path, { signal, headers: { Accept: 'application/json' }, redirect: 'manual' });
    } catch (error) {
      // A fetch that gets no answer fails with a TypeError. Anything else,
      // such as a request given up on purpose, is passed on as it is.
      if (error instanceof TypeError) throw new NetworkError();
      throw error;
    }
    if (saysSignedOut(response)) throw new SignedOutError();
    if (!response.ok) {
      let said = '';
      try {
        said = (await response.text()).trim().slice(0, 300);
      } catch {
        // Nothing more to say than the status.
      }
      throw new ApiError(response.status, 'The dashboard api answered ' + response.status + (said ? ': ' + said : ''));
    }
    return (await response.json()) as T;
  }

  return {
    overview: (moment, signal) => get<Overview>('/overview' + query(moment), signal),
    pipelineGrid: (pipeline, moment, signal) =>
      get<Grid>('/pipelines/' + encodeURIComponent(pipeline) + '/grid' + query(moment), signal),
    environmentGrid: (environment, moment, signal) =>
      get<Grid>('/environments/' + encodeURIComponent(environment) + '/grid' + query(moment), signal),
    config: (signal) => get<Config>('/config', signal),
    history: (signal) => get<HistoryDocument>('/history', signal),
    pipelineTimeline: (pipeline, window, signal) =>
      get<Timeline>('/pipelines/' + encodeURIComponent(pipeline) + '/timeline' + windowQuery(window), signal),
    environmentTimeline: (environment, window, signal) =>
      get<Timeline>('/environments/' + encodeURIComponent(environment) + '/timeline' + windowQuery(window), signal),
    podUse: (environment, pod, window, signal) =>
      get<Use>('/environments/' + encodeURIComponent(environment) + '/pods/' + encodeURIComponent(pod) + '/use' + windowQuery({ from: window.from, to: window.to }), signal),
    workloadUse: (environment, kind, name, window, signal) =>
      get<Use>(
        '/environments/' + encodeURIComponent(environment) + '/workloads/' + encodeURIComponent(kind) + '/' + encodeURIComponent(name) + '/use' + windowQuery({ from: window.from, to: window.to }),
        signal,
      ),
  };
}
