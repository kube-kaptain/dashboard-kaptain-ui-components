// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar's scale: where its marks go, and which moment a place on the
// bar stands for.

export interface Mark {
  label: string;
  hoursAgo: number;
}

// Slider units between two marks.
export const STEP = 100;

const MARKS: Mark[] = [
  { label: 'now', hoursAgo: 0 },
  { label: '1 hour ago', hoursAgo: 1 },
  { label: '6 hours ago', hoursAgo: 6 },
  { label: '1 day ago', hoursAgo: 24 },
  { label: '3 days ago', hoursAgo: 72 },
  { label: '1 week ago', hoursAgo: 168 },
  { label: '2 weeks ago', hoursAgo: 336 },
  { label: '3 weeks ago', hoursAgo: 504 },
  { label: '6 weeks ago', hoursAgo: 1008 },
  { label: '3 months ago', hoursAgo: 2160 },
];

// The marks for a history that goes back so many hours: the usual ones that
// fall inside it, then one for its far end if that is well past the last of
// them. With no history there is only now.
export function marksFor(spanHours: number): Mark[] {
  const marks = MARKS.filter((mark) => mark.hoursAgo <= spanHours);
  if (marks.length === 0) return [MARKS[0]];
  const last = marks[marks.length - 1].hoursAgo;
  if (spanHours > 0 && (last === 0 || spanHours > last * 1.2)) {
    marks.push({ label: 'earliest', hoursAgo: spanHours });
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
