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

// The logarithmic scale's marks for a history that goes back so many hours:
// the usual ones that fall inside it, then one for its far end if that is
// well past the last of them. With no history there is only now.
export function marksFor(spanHours: number): Mark[] {
  const marks = MARKS.filter((mark) => mark.hoursAgo <= spanHours);
  if (marks.length === 0) return [{ ...MARKS[0], place: 1 }];
  const last = marks[marks.length - 1].hoursAgo;
  if (spanHours > 0 && (last === 0 || spanHours > last * 1.2)) {
    marks.push({ label: 'start', short: 'start', hoursAgo: spanHours });
  }
  return marks.map((mark, index) => ({ ...mark, place: marks.length < 2 ? 1 : 1 - index / (marks.length - 1) }));
}

export function sliderMax(marks: Mark[]): number {
  return (marks.length - 1) * STEP;
}

export function logScale(spanHours: number): Scale {
  const marks = marksFor(spanHours);
  return { kind: 'log', marks, max: sliderMax(marks) };
}

// How far apart the linear scale's marks may be, in hours: the least of
// these that leaves no more marks than there is room for.
const GAPS = [1, 2, 3, 6, 12, 24, 48, 168, 336, 720];
const MOST_BETWEEN = 6;

// A mark this near an end of the bar would sit under that end's own, and is
// left out.
const TOO_NEAR_AN_END = 0.06;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Weeks are counted from a Monday. The first moment there is a number for
// was a Thursday.
const TO_A_MONDAY_HOURS = 4 * 24;

function twoDigits(amount: number): string {
  return (amount < 10 ? '0' : '') + amount;
}

// The linear scale for a history that goes back so many hours from a moment:
// now, the far end, and between them dates, in UTC, at whole days or whole
// hours, each where it falls.
export function linearScale(spanHours: number, latestMs: number): Scale {
  const now: Mark = { label: 'now', short: 'now', hoursAgo: 0, place: 1 };
  if (!(spanHours > 0)) return { kind: 'linear', marks: [now], max: LINEAR_MAX };

  let gap = GAPS[GAPS.length - 1];
  for (let index = 0; index < GAPS.length; index++) {
    if (spanHours / GAPS[index] <= MOST_BETWEEN) {
      gap = GAPS[index];
      break;
    }
  }
  const offset = gap >= 168 ? TO_A_MONDAY_HOURS : 0;
  const latestHours = latestMs / HOUR_MS;
  const between: Mark[] = [];
  // From the last whole gap before now, back to where history starts.
  for (let at = Math.floor((latestHours - offset) / gap) * gap + offset; at > latestHours - spanHours; at -= gap) {
    const hoursAgo = latestHours - at;
    const place = 1 - hoursAgo / spanHours;
    if (place < TOO_NEAR_AN_END || place > 1 - TOO_NEAR_AN_END) continue;
    const moment = new Date(at * HOUR_MS);
    const date = moment.getUTCDate() + ' ' + MONTHS[moment.getUTCMonth()];
    const time = twoDigits(moment.getUTCHours()) + ':00';
    between.push(
      gap >= 24
        ? { label: DAYS[moment.getUTCDay()] + ' ' + date, short: date, hoursAgo, place }
        : { label: date + ' ' + time, short: time, hoursAgo, place },
    );
  }
  const start: Mark = { label: 'start', short: 'start', hoursAgo: spanHours, place: 0 };
  return { kind: 'linear', marks: [now].concat(between, [start]), max: LINEAR_MAX };
}

export function scaleFor(kind: ScaleKind, spanHours: number, latestMs: number): Scale {
  return kind === 'linear' ? linearScale(spanHours, latestMs) : logScale(spanHours);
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
