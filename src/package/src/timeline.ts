// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar's scale: where its marks go, and which moment a place on the
// bar stands for.

export interface Mark {
  label: string;
  // The same in a few letters, for a bar with no room for the words.
  short: string;
  hoursAgo: number;
}

// Slider units between two marks.
export const STEP = 100;

const MARKS: Mark[] = [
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

// The marks for a history that goes back so many hours: the usual ones that
// fall inside it, then one for its far end if that is well past the last of
// them. With no history there is only now.
export function marksFor(spanHours: number): Mark[] {
  const marks = MARKS.filter((mark) => mark.hoursAgo <= spanHours);
  if (marks.length === 0) return [MARKS[0]];
  const last = marks[marks.length - 1].hoursAgo;
  if (spanHours > 0 && (last === 0 || spanHours > last * 1.2)) {
    marks.push({ label: 'start', short: 'start', hoursAgo: spanHours });
  }
  return marks;
}

export function sliderMax(marks: Mark[]): number {
  return (marks.length - 1) * STEP;
}

// The marks are evenly spaced along the bar but not in time (an hour, a day,
// a week), so the recent past gets as much room as the distant. Between two
// marks time runs evenly, and any moment in between can be shown. The bar
// runs from the past on the left to now on the right.
export function hoursAtValue(marks: Mark[], value: number): number {
  if (marks.length < 2) return 0;
  const position = (sliderMax(marks) - value) / STEP; // 0 at now, rising into the past
  const lower = Math.max(0, Math.min(marks.length - 2, Math.floor(position)));
  const near = marks[lower].hoursAgo;
  const far = marks[lower + 1].hoursAgo;
  return near + (far - near) * (position - lower);
}

// The other way: where on the bar a moment so many hours back falls.
export function valueAtHours(marks: Mark[], hours: number): number {
  const max = sliderMax(marks);
  if (marks.length < 2 || hours <= 0) return max;
  for (let index = 0; index < marks.length - 1; index++) {
    const near = marks[index].hoursAgo;
    const far = marks[index + 1].hoursAgo;
    if (hours <= far) {
      return Math.round(max - (index + (hours - near) / (far - near)) * STEP);
    }
  }
  return 0;
}

// Where on the bar a moment falls, as a part of its length: 0 at the far
// end, 1 at now, and anything in between, not rounded to a slider unit. For
// what is drawn over the bar on the bar's own scale.
export function placeAtHours(marks: Mark[], hours: number): number {
  if (marks.length < 2 || hours <= 0) return 1;
  const last = marks.length - 1;
  for (let index = 0; index < last; index++) {
    const near = marks[index].hoursAgo;
    const far = marks[index + 1].hoursAgo;
    if (hours <= far) return 1 - (index + (hours - near) / (far - near)) / last;
  }
  return 0;
}

// The other way: how many hours back a place on the bar stands for.
export function hoursAtPlace(marks: Mark[], place: number): number {
  return hoursAtValue(marks, Math.max(0, Math.min(1, place)) * sliderMax(marks));
}

// --- Tracking ----------------------------------------------------------------
//
// The view is either at now, following it as it moves on, or holding one
// moment. Tracking is on exactly when no moment is held. A moment is given
// in milliseconds, and no moment at all means now.

const HOUR_MS = 3600000;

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
