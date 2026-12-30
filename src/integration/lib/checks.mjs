// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// How a check says what it found. Each thing it holds the page to is a line:
// "ok" and what, or "FAILED" and what, with what it got. A figure that is
// for reading and is neither is a line of its own, set in.
//
// run prints PASS or FAIL for the check as a whole, the figures of one that
// passed, and everything one that failed had to say.

let failures = 0;

function shown(value) {
  return typeof value === 'string' ? '"' + value + '"' : JSON.stringify(value);
}

export function ok(condition, what, got) {
  if (condition) {
    console.log('  ok: ' + what);
    return true;
  }
  failures += 1;
  console.log('  FAILED: ' + what + (got === undefined ? '' : ' (got ' + shown(got) + ')'));
  return false;
}

export function equal(got, wanted, what) {
  return ok(JSON.stringify(got) === JSON.stringify(wanted), what + ': ' + shown(wanted), got);
}

// A figure for reading: shown under a check that passed.
export function figure(text) {
  console.log('      ' + text);
}

// The end of a check: the page must have thrown nothing, and the check's
// exit says whether everything held.
export function finish(page) {
  if (page) ok(page.problems.length === 0, 'the page threw nothing', page.problems.length ? page.problems.join(' | ').slice(0, 600) : undefined);
  process.exitCode = failures > 0 ? 1 : 0;
}
