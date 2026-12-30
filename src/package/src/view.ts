// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// What a link to the dashboard can say: which tab, which moment, and how the
// grid is arranged. A host keeps this in its address so a view can be shared.

import type { Mode } from './rows';
import type { ScaleKind, Zoom } from './timeline';

export type ThemeChoice = 'auto' | 'light' | 'dark';

export interface View {
  // pipeline:<id> or environment:<name>. Empty is the first pipeline.
  tab: string;
  mode: Mode;
  // The priority rule's id. Null is the api's default.
  strategy: string | null;
  // The moment shown, as an RFC 3339 time. Null is now.
  at: string | null;
  // name, kind, score, or env:<environment name>.
  sortKey: string;
  sortDir: 1 | -1;
  filter: string;
  // The time bar's scale.
  scale: ScaleKind;
  // The window the time bar covers, where the reader has chosen one. Either
  // both of its ends, as RFC 3339 times, for a window that stays where it
  // is. Or its length in seconds, for one that ends at now and follows it.
  // With none of the three, the bar covers the whole of history.
  from: string | null;
  to: string | null;
  span: number | null;
}

export const DEFAULT_VIEW: View = {
  tab: '',
  mode: 'expanded',
  strategy: null,
  at: null,
  sortKey: 'score',
  sortDir: 1,
  filter: '',
  scale: 'linear',
  from: null,
  to: null,
  span: null,
};

function stamp(moment: number): string {
  return new Date(Math.round(moment / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// The window a view says, if it says one that can be used.
export function zoomOfView(view: Pick<View, 'from' | 'to' | 'span'>): Zoom | null {
  if (view.from && view.to) {
    const startMs = Date.parse(view.from);
    const endMs = Date.parse(view.to);
    if (endMs > startMs) return { spanMs: endMs - startMs, endMs };
  }
  if (view.span && view.span > 0) return { spanMs: view.span * 1000, endMs: null };
  return null;
}

// The other way: how a view says a window, or says there is none.
export function viewOfZoom(zoom: Zoom | null): Pick<View, 'from' | 'to' | 'span'> {
  if (!zoom) return { from: null, to: null, span: null };
  if (zoom.endMs === null) return { from: null, to: null, span: Math.max(1, Math.round(zoom.spanMs / 1000)) };
  return { from: stamp(zoom.endMs - zoom.spanMs), to: stamp(zoom.endMs), span: null };
}

// What is selected, for the detail under the grid.
export interface Selection {
  level: 'product' | 'workload';
  // The unit's id.
  unit: string;
  // The workload row's id, when a workload or one of its pods is selected.
  workload: string | null;
  environment: string;
  pod: string | null;
}

const MODES: Mode[] = ['products', 'expanded', 'workloads'];

// A view as a query string, leaving out whatever is at its default. The tab
// is not in it: a host puts that in the path.
export function viewToQuery(view: View): string {
  const parts: string[] = [];
  if (view.at) parts.push('at=' + encodeURIComponent(view.at));
  if (view.strategy) parts.push('strategy=' + encodeURIComponent(view.strategy));
  if (view.mode !== DEFAULT_VIEW.mode) parts.push('view=' + view.mode);
  if (view.sortKey !== DEFAULT_VIEW.sortKey || view.sortDir !== 1) {
    parts.push('sort=' + encodeURIComponent((view.sortDir === -1 ? '-' : '') + view.sortKey));
  }
  if (view.filter) parts.push('filter=' + encodeURIComponent(view.filter));
  if (view.scale !== DEFAULT_VIEW.scale) parts.push('scale=' + view.scale);
  if (view.from && view.to) parts.push('from=' + encodeURIComponent(view.from), 'to=' + encodeURIComponent(view.to));
  else if (view.span) parts.push('span=' + view.span);
  return parts.join('&');
}

// The other way. Anything not understood is left at its default.
export function viewFromQuery(query: string): Partial<View> {
  const view: Partial<View> = {};
  query
    .replace(/^\?/, '')
    .split('&')
    .forEach((pair) => {
      if (!pair) return;
      const cut = pair.indexOf('=');
      const key = cut < 0 ? pair : pair.slice(0, cut);
      let value = '';
      try {
        value = decodeURIComponent((cut < 0 ? '' : pair.slice(cut + 1)).replace(/\+/g, ' '));
      } catch {
        return;
      }
      if (key === 'at' && !Number.isNaN(Date.parse(value))) view.at = value;
      else if (key === 'strategy' && value) view.strategy = value;
      else if (key === 'view' && MODES.indexOf(value as Mode) >= 0) view.mode = value as Mode;
      else if (key === 'filter') view.filter = value;
      else if (key === 'scale' && (value === 'log' || value === 'linear')) view.scale = value;
      else if (key === 'from' && !Number.isNaN(Date.parse(value))) view.from = value;
      else if (key === 'to' && !Number.isNaN(Date.parse(value))) view.to = value;
      else if (key === 'span' && /^[1-9][0-9]*$/.test(value)) view.span = Number(value);
      else if (key === 'sort' && value) {
        view.sortDir = value.charAt(0) === '-' ? -1 : 1;
        view.sortKey = value.replace(/^-/, '');
      }
    });
  return view;
}
