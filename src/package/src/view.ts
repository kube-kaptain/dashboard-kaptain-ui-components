// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// What a link to the dashboard can say: which tab, which moment, and how the
// grid is arranged. A host keeps this in its address so a view can be shared.

import type { Mode } from './rows';
import type { ScaleKind } from './timeline';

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
};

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
      else if (key === 'sort' && value) {
        view.sortDir = value.charAt(0) === '-' ? -1 : 1;
        view.sortKey = value.replace(/^-/, '');
      }
    });
  return view;
}
