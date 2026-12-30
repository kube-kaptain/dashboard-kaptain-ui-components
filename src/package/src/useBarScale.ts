// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar's scale for the stretch it covers, worked out the one way for
// everything that is laid out along it: the bar itself, the graph over it,
// and the graphs of use, which have to put a moment at the same place.

import { useMemo } from 'react';
import type { Zone } from './format';
import { scaleFor } from './timeline';
import type { Scale, ScaleKind } from './timeline';

export interface BarScale {
  scale: Scale;
  // Whether the bar's right-hand end is now.
  endsNow: boolean;
}

// spanHours is how long the stretch is, and endMs the moment at its
// right-hand end. nowMs is now, where that end is not: left out, the stretch
// ends at now. windowed says the stretch is a window the reader chose, not
// the whole of history.
// zone is the zone its dates are written in.
export function useBarScale(
  kind: ScaleKind,
  spanHours: number,
  endMs: number,
  nowMs: number | undefined,
  windowed: boolean,
  zone: Zone = 'utc',
): BarScale {
  const endsNow = nowMs === undefined || nowMs - endMs < 1000;
  // The whole of history: the scale only changes when history grows by a
  // quarter of an hour, not with every moment that goes by, and its dates
  // are placed afresh each minute, as now moves on. A window is exactly
  // the stretch it is, to the moment.
  const quarterHours = Math.round(spanHours * 4);
  const minute = kind === 'linear' ? Math.floor(endMs / 60000) : 0;
  const span = windowed ? spanHours : quarterHours / 4;
  const end = windowed ? endMs : minute * 60000;
  const scale = useMemo(() => scaleFor(kind, span, end, { now: endsNow, whole: !windowed }, zone), [kind, span, end, endsNow, windowed, zone]);
  return { scale, endsNow };
}
