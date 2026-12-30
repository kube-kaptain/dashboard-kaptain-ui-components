// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// How amounts and lengths of time are written.

const MEBIBYTE = 1024 * 1024;

export function formatCpu(millicores: number | null | undefined): string {
  if (!millicores) return 'none';
  if (millicores < 1000) return millicores + 'm';
  const cores = millicores / 1000;
  return Math.round(cores * 100) / 100 + (cores === 1 ? ' core' : ' cores');
}

// Bytes in, mebibytes or gibibytes out.
export function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return 'none';
  const mebibytes = bytes / MEBIBYTE;
  if (mebibytes < 1) return Math.max(1, Math.round(bytes / 1024)) + 'Ki';
  if (mebibytes < 1024) return Math.round(mebibytes) + 'Mi';
  return Math.round(mebibytes / 102.4) / 10 + 'Gi';
}

export function formatHours(hours: number): string {
  if (hours < 1) return Math.max(1, Math.round(hours * 60)) + 'm';
  if (hours < 48) return Math.round(hours) + 'h';
  return Math.floor(hours / 24) + 'd ' + (Math.round(hours) % 24) + 'h';
}

// How long something ran, closer than formatHours gives it: a container
// that keeps failing often runs for seconds.
export function formatSpan(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return whole + 's';
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return minutes + 'm';
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours + 'h ' + (minutes % 60) + 'm';
  return Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h';
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function ordinal(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return day + 'th';
  return day + (['th', 'st', 'nd', 'rd'][day % 10] || 'th');
}

export function twoDigits(amount: number): string {
  return (amount < 10 ? '0' : '') + amount;
}

// Which clock times are written by: UTC, or the reader's own.
export type Zone = 'utc' | 'local';

// The zone every time on the page is written in, unless one is asked for by
// name. It is the reader's choice, the one for the whole page, and is set
// by the dashboard as it draws: so it is kept here, where what writes a
// time finds it, and not handed down through everything that might.
let pageZone: Zone = 'utc';

export function setZone(zone: Zone): void {
  pageZone = zone;
}

export function zoneInForce(): Zone {
  return pageZone;
}

export interface MomentParts {
  year: number;
  // 0 is January.
  month: number;
  date: number;
  // 0 is Sunday.
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
}

// A moment as its date and time of day in a zone.
export function partsOf(ms: number, zone: Zone = pageZone): MomentParts {
  const moment = new Date(ms);
  if (zone === 'local') {
    return {
      year: moment.getFullYear(),
      month: moment.getMonth(),
      date: moment.getDate(),
      day: moment.getDay(),
      hours: moment.getHours(),
      minutes: moment.getMinutes(),
      seconds: moment.getSeconds(),
    };
  }
  return {
    year: moment.getUTCFullYear(),
    month: moment.getUTCMonth(),
    date: moment.getUTCDate(),
    day: moment.getUTCDay(),
    hours: moment.getUTCHours(),
    minutes: moment.getUTCMinutes(),
    seconds: moment.getUTCSeconds(),
  };
}

// How far ahead of UTC a zone is at a moment, in minutes.
export function minutesAhead(ms: number, zone: Zone = pageZone): number {
  return zone === 'local' ? -new Date(ms).getTimezoneOffset() : 0;
}

// What a zone is called at a moment: UTC, or how far the reader's own clock
// is from it, as in UTC+13 or UTC-3:30.
export function zoneSaid(ms: number, zone: Zone = pageZone): string {
  const ahead = minutesAhead(ms, zone);
  if (zone === 'utc') return 'UTC';
  const away = Math.abs(ahead);
  return 'UTC' + (ahead < 0 ? '-' : '+') + Math.floor(away / 60) + (away % 60 ? ':' + twoDigits(away % 60) : '');
}

// A moment written out: 25th Jan 2026, 13:45 UTC. Null when it is not
// known. With seconds where a minute is too coarse to tell two apart. In
// the page's zone, unless another is asked for.
export function formatMoment(text: string | undefined, seconds = false, zone: Zone = pageZone): string | null {
  if (!text) return null;
  const ms = new Date(text).getTime();
  if (Number.isNaN(ms)) return null;
  const parts = partsOf(ms, zone);
  return (
    ordinal(parts.date) +
    ' ' +
    MONTHS[parts.month] +
    ' ' +
    parts.year +
    ', ' +
    twoDigits(parts.hours) +
    ':' +
    twoDigits(parts.minutes) +
    (seconds ? ':' + twoDigits(parts.seconds) : '') +
    ' ' +
    zoneSaid(ms, zone)
  );
}

// A moment as a date and time input takes and gives it, to the minute, in
// a zone: 2026-01-25T13:45. And the moment such a value means there, or
// null if it is not one.
export function toInputValue(ms: number, zone: Zone = pageZone): string {
  const parts = partsOf(ms, zone);
  return parts.year + '-' + twoDigits(parts.month + 1) + '-' + twoDigits(parts.date) + 'T' + twoDigits(parts.hours) + ':' + twoDigits(parts.minutes);
}

export function fromInputValue(value: string, zone: Zone = pageZone): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  const ms = zone === 'local' ? new Date(value.slice(0, 16)).getTime() : Date.parse(value.slice(0, 16) + ':00Z');
  return Number.isNaN(ms) ? null : ms;
}

// Two moments written out to be told apart: to the minute, or to the second
// where they fall in the same minute.
export function formatMoments(first: string, second: string): [string, string] {
  const coarse = [formatMoment(first), formatMoment(second)];
  const fine = coarse[0] === coarse[1];
  return [formatMoment(first, fine) || first, formatMoment(second, fine) || second];
}

export function formatScore(score: number): string {
  return score.toLocaleString('en-US');
}

// Hours from one moment to a later one. Null when either is not known.
export function hoursBetween(from: string | undefined, to: Date): number | null {
  if (!from) return null;
  const start = Date.parse(from);
  if (Number.isNaN(start)) return null;
  return Math.max(0, (to.getTime() - start) / 3600000);
}

function plural(count: number, word: string): string {
  return count + ' ' + word + (count === 1 ? '' : 's');
}

// How far back a moment is, in words.
export function timeSaid(hours: number): string {
  if (hours < 1 / 60) return 'now';
  if (hours < 1) return plural(Math.max(1, Math.round(hours * 60)), 'minute') + ' ago';
  if (hours < 48) return plural(Math.round(hours), 'hour') + ' ago';
  const whole = Math.round(hours);
  const weeks = Math.floor(whole / 168);
  const days = Math.floor((whole % 168) / 24);
  const rest = whole % 24;
  const parts: string[] = [];
  if (weeks) parts.push(plural(weeks, 'week'));
  if (days) parts.push(plural(days, 'day'));
  if (rest && !weeks) parts.push(plural(rest, 'hour'));
  return parts.join(' ') + ' ago';
}

function parseVersion(text: string): number[] {
  return String(text)
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
}

// Dotted versions, part by part as numbers.
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
