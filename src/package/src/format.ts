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
