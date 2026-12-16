// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The dashboard api, as far as a UI uses it: three documents, all read.

import type { Config, Grid, Overview } from './types';

export interface Moment {
  // The moment to show, as an RFC 3339 time. Left out, it is now.
  at?: string | null;
  // The id of the priority rule. Left out, it is the api's default.
  strategy?: string | null;
}

export interface DashboardClient {
  overview(moment?: Moment, signal?: AbortSignal): Promise<Overview>;
  pipelineGrid(pipeline: string, moment?: Moment, signal?: AbortSignal): Promise<Grid>;
  environmentGrid(environment: string, moment?: Moment, signal?: AbortSignal): Promise<Grid>;
  config(signal?: AbortSignal): Promise<Config>;
}

export type Fetch = (input: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

// A request the api answered with something other than success.
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function query(moment?: Moment): string {
  const parts: string[] = [];
  if (moment && moment.at) parts.push('at=' + encodeURIComponent(moment.at));
  if (moment && moment.strategy) parts.push('strategy=' + encodeURIComponent(moment.strategy));
  return parts.length > 0 ? '?' + parts.join('&') : '';
}

// baseUrl is whatever comes before /api: empty when the api is served from
// the page's own origin, or the address of a proxy in front of it. fetchImpl
// is for hosts that add their own credentials to a request.
export function createClient(baseUrl: string = '', fetchImpl?: Fetch): DashboardClient {
  const root = baseUrl.replace(/\/+$/, '') + '/api/v1';
  const doFetch: Fetch = fetchImpl || ((input, init) => fetch(input, init));

  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    const response = await doFetch(root + path, { signal, headers: { Accept: 'application/json' } });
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
  };
}
