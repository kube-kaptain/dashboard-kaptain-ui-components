// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The page the checks look at: the dashboard, filling the window, built from
// the components' own source as it stands. It does what a host is expected
// to and no more: it puts the tab in the address's path and the rest of the
// view in its query, so that a check can open the page on any view and read
// back what the page says the view is.
//
// The standalone site is the real host. This is only as much of one as the
// components need to be looked at without it.

import { createRoot } from 'react-dom/client';
import { Dashboard, viewFromQuery, viewToQuery } from 'dashboard-kaptain-ui-components';
import type { View } from 'dashboard-kaptain-ui-components';

// /pipelines/<id> and /environments/<name> are tabs. Anything else is none,
// and the dashboard opens on the first there is.
function tabOf(path: string): string {
  const found = path.match(/^\/(pipelines|environments)\/([^/]+)/);
  if (!found) return '';
  return (found[1] === 'pipelines' ? 'pipeline:' : 'environment:') + decodeURIComponent(found[2]);
}

function addressOf(view: View): string {
  const cut = view.tab.indexOf(':');
  const path = cut < 0 ? '/' : '/' + (view.tab.slice(0, cut) === 'pipeline' ? 'pipelines' : 'environments') + '/' + encodeURIComponent(view.tab.slice(cut + 1));
  const query = viewToQuery(view);
  return path + (query ? '?' + query : '');
}

function follow(view: View) {
  const address = addressOf(view);
  if (address !== window.location.pathname + window.location.search) window.history.replaceState(null, '', address);
}

const tab = tabOf(window.location.pathname);
const initial = { ...viewFromQuery(window.location.search), ...(tab ? { tab } : {}) };

const root = document.getElementById('root');
if (root) createRoot(root).render(<Dashboard initialView={initial} onViewChange={follow} />);
