// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar's scale: where its marks go, and which moment a place on the
// bar stands for.
//
// There are two. Logarithmic gives the recent past as much room as the
// distant: its marks are an hour, a day, a week back and so on, evenly
// spaced along the bar. Linear gives every hour the same width, and its
// marks are dates. Either way the bar runs from the past on the left to now
// on the right, and between two marks time runs evenly.

import { MONTHS, minutesAhead, partsOf, twoDigits } from './format';
import type { MomentParts, Zone } from './format';

export type ScaleKind = 'log' | 'linear';

export interface Mark {
  label: string;
  // The same in a few letters, for a bar with no room for the words.
  short: string;
  hoursAgo: number;
  // Where along the bar it stands: 0 at the far end, 1 at now.
  place: number;
}

export interface Scale {
  kind: ScaleKind;
  // Now first, then further back, to the far end last.
  marks: Mark[];
  // The slider's units from one end of the bar to the other.
  max: number;
}

// Slider units between two marks of the logarithmic scale.
export const STEP = 100;

// Slider units along the whole of the linear scale.
const LINEAR_MAX = 2000;

const HOUR_MS = 3600000;

const MARKS: { label: string; short: string; hoursAgo: number }[] = [
  { label: 'now', short: 'now', hoursAgo: 0 },
  { label: '1 hour ago', short: '1h', hoursAgo: 1 },
  { label: '6 hours ago', short: '6h', hoursAgo: 6 },
  { label: '1 day ago', short: '1d', hoursAgo: 24 },
  { label: '3 days ago', short: '3d', hoursAgo: 72 },
  { label: '1 week ago', short: '1w', hoursAgo: 168 },
  { label: '2 weeks ago', short: '2w', hoursAgo: 336 },
  { label: '3 weeks ago', short: '3w', hoursAgo: 504 },
  { label: '6 weeks ago', short: '6w', hoursAgo: 1008 },
  { label: '3 months ago', short: '3mo', hoursAgo: 2160 },
];

// One of the usual marks this near a window's far end has no room beside
// the end's own, and is left out.
const NEAR_THE_FAR_END = 0.85;

// The logarithmic scale's marks for a stretch that goes back so many hours:
// the usual ones that fall inside it, then one for its far end. With no
// stretch there is only now.
//
// The whole of history ends where its last usual mark is, unless it goes on
// well past it: a bar of three weeks and a day is a bar of three weeks. A
// window the reader chose is `exact`: its far end is the window's own,
// wherever the usual marks fall.
export function marksFor(spanHours: number, exact: boolean = false): Mark[] {
  let marks = MARKS.filter((mark) => mark.hoursAgo <= spanHours);
  if (marks.length === 0) return [{ ...MARKS[0], place: 1 }];
  const far = { label: 'start', short: 'start', hoursAgo: spanHours };
  if (exact) {
    marks = marks.filter((mark) => mark.hoursAgo === 0 || mark.hoursAgo <= spanHours * NEAR_THE_FAR_END);
    if (spanHours > 0) marks.push(far);
  } else {
    const last = marks[marks.length - 1].hoursAgo;
    if (spanHours > 0 && (last === 0 || spanHours > last * 1.2)) marks.push(far);
  }
  return marks.map((mark, index) => ({ ...mark, place: marks.length < 2 ? 1 : 1 - index / (marks.length - 1) }));
}

export function sliderMax(marks: Mark[]): number {
  return (marks.length - 1) * STEP;
}

export function logScale(spanHours: number, exact: boolean = false): Scale {
  const marks = marksFor(spanHours, exact);
  return { kind: 'log', marks, max: sliderMax(marks) };
}

// How far apart the linear scale's marks may be, in minutes: the least of
// these that leaves no more marks than there is room for.
const GAPS = [5, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080, 20160, 43200];
const MOST_BETWEEN = 6;
const DAY_MINUTES = 1440;
const WEEK_MINUTES = 10080;
const MINUTE_MS = 60000;

// A mark this near an end of the bar would sit under that end's own, and is
// left out.
const TOO_NEAR_AN_END = 0.06;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Weeks are counted from a Monday. The first moment there is a number for
// was a Thursday.
const TO_A_MONDAY_MINUTES = 4 * DAY_MINUTES;

function dateOf(parts: MomentParts): string {
  return parts.date + ' ' + MONTHS[parts.month];
}

function timeOf(parts: MomentParts): string {
  return twoDigits(parts.hours) + ':' + twoDigits(parts.minutes);
}

// The linear scale for a stretch that goes back so many hours from a moment:
// its two ends, and between them dates at whole days, hours or minutes,
// each where it falls. Whole by the clock of the zone the dates are written
// in: midnight is the reader's own where the reader's own clock is used. The
// zone is taken to be as far from UTC all along the stretch as it is at its
// end: across a change of the clocks, the marks before it are an hour out.
export function linearScale(spanHours: number, latestMs: number, zone: Zone = 'utc'): Scale {
  const now: Mark = { label: 'now', short: 'now', hoursAgo: 0, place: 1 };
  if (!(spanHours > 0)) return { kind: 'linear', marks: [now], max: LINEAR_MAX };

  // Worked out in whole minutes, which a gap is always a whole number of.
  const spanMinutes = spanHours * 60;
  let gap = GAPS[GAPS.length - 1];
  for (let index = 0; index < GAPS.length; index++) {
    if (spanMinutes / GAPS[index] <= MOST_BETWEEN) {
      gap = GAPS[index];
      break;
    }
  }
  // A gap counted from a Monday, and from midnight by the zone's clock.
  const offset = (gap >= WEEK_MINUTES ? TO_A_MONDAY_MINUTES : 0) - minutesAhead(latestMs, zone);
  const latestMinutes = latestMs / MINUTE_MS;
  const between: Mark[] = [];
  // From the last whole gap before the end, back to where the stretch starts.
  for (let at = Math.floor((latestMinutes - offset) / gap) * gap + offset; at > latestMinutes - spanMinutes; at -= gap) {
    const hoursAgo = (latestMinutes - at) / 60;
    const place = 1 - hoursAgo / spanHours;
    if (place < TOO_NEAR_AN_END || place > 1 - TOO_NEAR_AN_END) continue;
    const parts = partsOf(at * MINUTE_MS, zone);
    const date = dateOf(parts);
    const time = timeOf(parts);
    between.push(
      gap >= DAY_MINUTES
        ? { label: DAYS[parts.day] + ' ' + date, short: date, hoursAgo, place }
        : { label: date + ' ' + time, short: time, hoursAgo, place },
    );
  }
  const start: Mark = { label: 'start', short: 'start', hoursAgo: spanHours, place: 0 };
  return { kind: 'linear', marks: [now].concat(between, [start]), max: LINEAR_MAX };
}

// What the stretch a bar covers is: whether its right-hand end is now, and
// whether it is the whole of history. Neither is so for a window in the past.
export interface Ends {
  now: boolean;
  whole: boolean;
}

const WHOLE_TO_NOW: Ends = { now: true, whole: true };

// How long a stretch has to be before its marks say days, not times of day.
const DATES_FROM_HOURS = 48;

// How near an end that says when it is a date of the linear scale may stand.
const BESIDE_A_DATED_END = 0.13;

// The scale for a stretch of so many hours up to a moment. Its marks say
// "now" and "start" only of an end that is that, and how long ago only when
// the stretch ends at now: any other mark says when it is.
export function scaleFor(kind: ScaleKind, spanHours: number, latestMs: number, ends: Ends = WHOLE_TO_NOW, zone: Zone = 'utc'): Scale {
  const scale = kind === 'linear' ? linearScale(spanHours, latestMs, zone) : logScale(spanHours, !ends.whole);
  if (ends.now && ends.whole) return scale;
  const last = scale.marks.length - 1;
  const marks = scale.marks
    // An end that says when it is takes more room than "now" or "start":
    // a date of the linear scale that near it is left out.
    .filter((mark, index) => {
      if (kind !== 'linear' || index === 0 || index === last) return true;
      return (ends.whole || mark.place >= BESIDE_A_DATED_END) && (ends.now || mark.place <= 1 - BESIDE_A_DATED_END);
    })
    .map((mark, index, kept) => {
      const nearEnd = index === 0;
      const farEnd = index === kept.length - 1 && kept.length > 1;
      if (nearEnd ? ends.now : farEnd ? ends.whole : kind === 'linear' || ends.now) return mark;
      const parts = partsOf(latestMs - mark.hoursAgo * HOUR_MS, zone);
      const said = dateOf(parts) + ' ' + timeOf(parts);
      // A logarithmic mark between the ends of a window in the past: in
      // short, how far it is before the window's end, since the dates of
      // marks an hour and six hours back are the one date.
      if (!nearEnd && !farEnd) return { ...mark, label: said, short: '-' + mark.short };
      return { ...mark, label: said, short: spanHours < DATES_FROM_HOURS ? timeOf(parts) : dateOf(parts) };
    });
  return { ...scale, marks };
}

// Where on the bar a moment so many hours back falls, as a part of the bar's
// length: 0 at the far end, 1 at now, and anything in between, not rounded
// to a slider unit. A moment before the far end is at the far end.
export function placeAtHours(scale: Scale, hours: number): number {
  const marks = scale.marks;
  if (marks.length < 2 || hours <= 0) return 1;
  for (let index = 0; index < marks.length - 1; index++) {
    const near = marks[index];
    const far = marks[index + 1];
    if (hours <= far.hoursAgo) {
      return near.place + (far.place - near.place) * ((hours - near.hoursAgo) / (far.hoursAgo - near.hoursAgo));
    }
  }
  return marks[marks.length - 1].place;
}

// The other way: how many hours back a place on the bar stands for.
export function hoursAtPlace(scale: Scale, place: number): number {
  const marks = scale.marks;
  if (marks.length < 2) return 0;
  const at = Math.max(0, Math.min(1, place));
  for (let index = 0; index < marks.length - 1; index++) {
    const near = marks[index];
    const far = marks[index + 1];
    if (at >= far.place) {
      return near.hoursAgo + (far.hoursAgo - near.hoursAgo) * ((near.place - at) / (near.place - far.place));
    }
  }
  return marks[marks.length - 1].hoursAgo;
}

// The same in the slider's own units.
export function valueAtHours(scale: Scale, hours: number): number {
  return Math.round(placeAtHours(scale, hours) * scale.max);
}

export function hoursAtValue(scale: Scale, value: number): number {
  return hoursAtPlace(scale, scale.max > 0 ? value / scale.max : 1);
}

// --- The window ----------------------------------------------------------------
//
// The bar covers the whole of history unless the reader has chosen a window:
// a stretch of it, to look at more closely. A window ends at a moment, and
// stays where it is, or ends at now, and moves on with it.

export interface Zoom {
  spanMs: number;
  // Null for a window that ends at now and follows it.
  endMs: number | null;
}

// No window is shorter than this.
export const LEAST_WINDOW_MS = 60000;

// The stretch the bar covers, with or without a window.
export function windowOf(zoom: Zoom | null, earliestMs: number, nowMs: number): { startMs: number; endMs: number } {
  if (!zoom) return { startMs: earliestMs, endMs: nowMs };
  const endMs = zoom.endMs === null ? nowMs : zoom.endMs;
  return { startMs: endMs - zoom.spanMs, endMs };
}

// The window for a stretch the reader marked out, in either order. One
// marked right up to now, by a reader following now, goes on following it.
// Any other ends where it was marked to.
export function zoomTo(oneMs: number, otherMs: number, nowMs: number, tracking: boolean): Zoom {
  const endMs = Math.min(Math.max(oneMs, otherMs), nowMs);
  const spanMs = Math.max(LEAST_WINDOW_MS, endMs - Math.min(oneMs, otherMs));
  return { spanMs, endMs: tracking && nowMs - endMs < 1000 ? null : endMs };
}

// A window's end, held inside history: no later than now, and no earlier
// than leaves the window starting where history does, for a window shorter
// than history is.
function endHeld(endMs: number, spanMs: number, earliestMs: number, nowMs: number): number {
  const least = spanMs < nowMs - earliestMs ? earliestMs + spanMs : endMs;
  return Math.min(nowMs, Math.max(least, endMs));
}

// A window moved along by half its length, earlier or later. It stays where
// it is put: one that had been following now no longer does.
export function shifted(zoom: Zoom, direction: -1 | 1, earliestMs: number, nowMs: number): Zoom {
  const endMs = zoom.endMs === null ? nowMs : zoom.endMs;
  return { spanMs: zoom.spanMs, endMs: endHeld(endMs + (direction * zoom.spanMs) / 2, zoom.spanMs, earliestMs, nowMs) };
}

// A window moved, as long as it was, to have a moment in it: left where it
// is if the moment is inside it already, and put with the moment at its
// middle if it is not.
export function zoomAround(zoom: Zoom, moment: number, earliestMs: number, nowMs: number): Zoom {
  const endMs = zoom.endMs === null ? nowMs : zoom.endMs;
  if (moment >= endMs - zoom.spanMs && moment <= endMs) return { spanMs: zoom.spanMs, endMs };
  return { spanMs: zoom.spanMs, endMs: endHeld(moment + zoom.spanMs / 2, zoom.spanMs, earliestMs, nowMs) };
}

// A moment kept inside a stretch: where it is if it is inside, and at the
// nearer end if it is not.
export function momentIn(moment: number, startMs: number, endMs: number): number {
  return Math.max(startMs, Math.min(endMs, moment));
}

// --- Tracking ----------------------------------------------------------------
//
// The view is either at now, following it as it moves on, or holding one
// moment. Tracking is on exactly when no moment is held. A moment is given
// in milliseconds, and no moment at all means now.

// The reader put the bar so many hours back: that moment is held. Put at now,
// it is the now of this instant that is held, and it falls behind from here.
export function heldAt(hoursAgo: number, latestMs: number): number {
  return latestMs - Math.max(0, hoursAgo) * HOUR_MS;
}

// The bar on its way back to now. Until it arrives it shows moments in the
// past. Arrived, it holds none: the view is at now again, and follows it.
export function glidingAt(hoursAgo: number, latestMs: number): number | null {
  return hoursAgo <= 0 ? null : latestMs - hoursAgo * HOUR_MS;
}

// Tracking turned off by its button: the moment being shown is held, which
// for a view at now is the now of this instant. A moment already held stays.
export function pausedAt(moment: number | null, latestMs: number): number {
  return moment === null ? latestMs : moment;
}
