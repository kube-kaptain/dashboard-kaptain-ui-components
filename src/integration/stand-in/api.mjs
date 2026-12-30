// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// A stand-in for the dashboard and its api: serves a built page, answers any
// other path with that page, and answers /api as dashboard-kaptain-api does,
// from the spec's full examples and from figures it makes up.
//
//   node api.mjs <site folder> <fixtures folder> [port] [host]
//
// What it makes up is the same for a given moment however it is asked for:
// a narrower window of a timeline or of use shows the same shape in finer
// detail, and a day asked for twice is the same day. So what the page draws
// can be checked, and what a browser keeps is still right.
//
// What it does as the api does, because the page leans on it:
//   - an overview of now says how far history goes, and one of a named
//     moment does not: history is asked for by itself
//   - a timeline over a window that names an end well past goes out under a
//     tag, to be kept, and is answered "not changed" to a browser that holds it
//
// What it does not do: a grid is the same at every moment. Nothing here is
// stored, judged or scored.

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const [site, fixtures, port = '8870', host = '127.0.0.1'] = process.argv.slice(2);
if (!site || !fixtures) {
  console.error('usage: node api.mjs <site folder> <fixtures folder> [port] [host]');
  process.exit(1);
}

const read = (name) => JSON.parse(readFileSync(join(fixtures, name), 'utf8'));
const overview = read('overview-full.json');
const config = read('config-full.json');

// The spec's grid, made long enough to scroll: the product's workloads
// twenty times over. One environment's use is said to be from the day
// before, and one pod has a volume claim, so that both are there to be seen.
const ROWS = 20;
const grid = read('grid-full.json');
grid.units.forEach((unit) => {
  if (unit.kind !== 'product') return;
  const own = unit.workloads;
  unit.workloads = [];
  for (let copy = 0; copy < ROWS; copy++) {
    own.forEach((workload) => unit.workloads.push({ ...structuredClone(workload), id: workload.id + '-' + copy, name: workload.name + '-' + copy }));
  }
});
const elsewhen = grid.columns[1];
if (elsewhen) {
  elsewhen.useReadAt = '2026-12-09T14:31:00Z';
  elsewhen.useIsCurrent = false;
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const HOUR = 3600000;
const stamp = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// A number from some words, the same for the same words.
function mixed(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}

// --- Grids ---------------------------------------------------------------------

// The shop pipeline is the grid example as it is. Any other tab is the same
// rows laid over that tab's own environments, each column in the state the
// overview example gives it, so an out-of-date column and a no-data column
// can both be seen.
function gridFor(scope, names, ordered) {
  const from = grid.columns.map((column) => column.environment);
  const copy = structuredClone(grid);
  copy.scope = scope;
  copy.columns = names.map((name, index) => {
    const environment = overview.environments.filter((candidate) => candidate.name === name)[0];
    return {
      environment: name,
      displayName: environment.displayName,
      cluster: environment.cluster,
      state: environment.state,
      version: environment.version,
      lastReportAt: environment.lastReportAt,
      positionWeight: ordered ? Math.pow(2, index) : 1,
    };
  });
  const remap = (cells) => {
    const result = {};
    names.forEach((name, index) => {
      const cell = cells[from[index % from.length]];
      const environment = overview.environments.filter((candidate) => candidate.name === name)[0];
      if (cell && environment.state === 'reporting') result[name] = cell;
    });
    return result;
  };
  copy.units.forEach((unit) => {
    unit.cells = remap(unit.cells);
    unit.workloads.forEach((workload) => {
      workload.cells = remap(workload.cells);
    });
  });
  return copy;
}

// --- Timeline --------------------------------------------------------------------

// How a tab stands is worked out from which three-hour stretch a moment is in.
const STRETCH = 3 * HOUR;

function stoodAt(id, names, stretch) {
  const roll = mixed(id + '|' + stretch);
  const quiet = roll % 23 === 0;
  const score = roll % 11 === 0 ? 10040 : roll % 5 === 0 ? 1040 : roll % 3 === 0 ? 40 : 0;
  const bands = {};
  if (score >= 10000) bands.broken = 1;
  if (score >= 1000 && score < 10000) bands.dodgy = 1;
  if (score % 1000 === 40) bands.changed = 1;
  return {
    reporting: quiet ? Math.max(0, names.length - 1) : names.length,
    pods: (quiet ? 30 : 42) + ((roll >>> 8) % 9) + (Math.floor(stretch / 40) % 3) * 6,
    priority: { highest: score >= 10000 ? 10000 : score >= 1000 ? 1000 : score, sum: score, rows: Object.keys(bands).length },
    bands,
  };
}

function timelineFor(scope, names, query) {
  const from = Date.parse(query.get('from'));
  const to = query.get('to') ? Date.parse(query.get('to')) : Date.now();
  if (Number.isNaN(from) || from >= to) return null;
  const points = [];
  const deploys = [];
  let last = '';
  for (let stretch = Math.floor(from / STRETCH); stretch * STRETCH <= to; stretch++) {
    const stood = stoodAt(scope.id, names, stretch);
    const said = JSON.stringify(stood);
    if (said !== last) points.push({ at: stamp(Math.max(from, stretch * STRETCH)), ...stood });
    last = said;
    names.forEach((name) => {
      const roll = mixed(name + '|deploy|' + stretch);
      const started = stretch * STRETCH + 600000;
      if (roll % 19 !== 0 || started < from || started > to) return;
      const minor = stretch % 50;
      deploys.push({
        environment: name,
        at: stamp(started + 2000),
        state: roll % 7 === 0 ? 'failed' : 'stable',
        version: { from: '1.' + minor + '.0', to: '1.' + (minor + 1) + '.0' },
        startedAt: stamp(started),
        finishedAt: stamp(started + 391000),
      });
    });
  }
  return { apiVersion: 'kaptain.org/dashboard-timeline/1.5', from: stamp(from), to: stamp(to), scope, strategy: grid.strategy, environments: names, points, deploys };
}

// --- Use -------------------------------------------------------------------------

// What a pod was using at a moment: a slow wave with a quicker one on it and
// a burst now and then for CPU, a leak and a restart for memory, and storage
// that fills and is emptied.
function usedAt(seed, t) {
  const roll = (n) => mixed(seed + '|' + n) / 4294967295;
  const burst = mixed(seed + '|burst|' + Math.floor(t / (3 * HOUR))) % 11 === 0 && t % (3 * HOUR) < 12 * 60000 ? 520 : 0;
  const cpu = Math.max(5, 210 + 110 * Math.sin(t / (6 * HOUR) + roll(1) * 6) + 60 * Math.sin(t / (47 * 60000)) + 25 * Math.sin(t / 90000) + burst);
  const leak = (t % (55 * HOUR)) / (55 * HOUR);
  const memory = (300 + 420 * leak + 12 * Math.sin(t / (20 * 60000))) * 1048576;
  const disk = (18 + 70 * ((t % (120 * HOUR)) / (120 * HOUR))) * 1048576;
  const volume = (3.1 + 0.9 * ((t % (700 * HOUR)) / (700 * HOUR)) + 0.03 * Math.sin(t / (5 * HOUR))) * 1073741824;
  return { cpu, memory, disk, volume };
}

function useFor(environment, subject, query) {
  const from = Date.parse(query.get('from'));
  const to = query.get('to') ? Date.parse(query.get('to')) : Date.now();
  if (Number.isNaN(from) || from >= to) return null;
  const seed = environment + '|' + subject.name;
  const pods = subject.kind === 'pod' ? 1 : 3;
  const claims = /search|db|store|report/.test(subject.name) || subject.workloadKind === 'StatefulSet';
  // At most 480 spans, each a whole number of minutes, as the api gives.
  const period = Math.max(60, Math.ceil((to - from) / 480 / 60000) * 60) * 1000;
  const samples = [];
  for (let at = Math.ceil(from / period) * period; at <= to; at += period) {
    // Nothing could be read for an hour, now and then.
    if (mixed(seed + '|quiet|' + Math.floor(at / HOUR)) % 31 === 0) continue;
    const inside = [0.1, 0.3, 0.5, 0.7, 0.9].map((part) => usedAt(seed, at + period * part));
    const of = (measure) => {
      const values = inside.map((each) => each[measure] * (measure === 'volume' ? 1 : pods));
      return { average: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length), highest: Math.round(Math.max(...values)) };
    };
    const sample = { at: stamp(at), cpu: of('cpu'), memory: of('memory'), disk: of('disk') };
    if (subject.kind === 'workload') sample.pods = pods;
    if (claims) sample.volume = of('volume');
    samples.push(sample);
  }
  // What is asked for steps up and down every nine days: a resize in place
  // for a pod, a change of the workload's own for a workload.
  const NINE_DAYS = 9 * 24 * HOUR;
  const bounds = [];
  for (let step = Math.floor(from / NINE_DAYS); step * NINE_DAYS <= to; step++) {
    const bigger = step % 2 === 0 ? 1 : 1.5;
    const bound = {
      at: stamp(Math.max(from, step * NINE_DAYS)),
      pods,
      cpu: { request: Math.round(250 * bigger) * pods, limit: 1000 * pods },
      memory: { request: Math.round(512 * bigger) * 1048576 * pods, limit: 1024 * 1048576 * pods },
      disk: { limit: 128 * 1048576 * pods },
    };
    if (claims) bound.volume = { size: 10 * 1073741824 * pods };
    bounds.push(bound);
  }
  return { apiVersion: 'kaptain.org/dashboard-use/1.5', from: stamp(from), to: stamp(to), environment, subject, periodSeconds: period / 1000, samples, bounds };
}

// --- The api ---------------------------------------------------------------------

function pipelineScope(id) {
  const pipeline = overview.pipelines.filter((candidate) => candidate.id === id)[0];
  if (!pipeline) return null;
  return { scope: { kind: 'pipeline', id: pipeline.id, displayName: pipeline.displayName, ordered: pipeline.ordered }, names: pipeline.environments, ordered: pipeline.ordered };
}

function environmentScope(name) {
  const environment = overview.environments.filter((candidate) => candidate.name === name)[0];
  if (!environment) return null;
  return { scope: { kind: 'environment', id: environment.name, displayName: environment.displayName, ordered: false }, names: [environment.name], ordered: false };
}

function api(path, query) {
  const now = new Date().toISOString();
  if (path === '/api/v1/config') return config;
  if (path === '/api/v1/history') return { apiVersion: 'kaptain.org/dashboard-history/1.5', earliest: overview.history.earliest, latest: now };
  if (path === '/api/v1/overview') {
    if (query.get('at')) {
      const { history: _of_now, ...rest } = overview;
      return { ...rest, at: query.get('at') };
    }
    return { ...overview, at: now, history: { ...overview.history, latest: now } };
  }
  let found = path.match(/^\/api\/v1\/(pipelines|environments)\/([^/]+)\/(grid|timeline)$/);
  if (found) {
    const of = found[1] === 'pipelines' ? pipelineScope(found[2]) : environmentScope(found[2]);
    if (!of) return null;
    if (found[3] === 'timeline') return timelineFor(of.scope, of.names, query);
    if (found[1] === 'pipelines' && of.scope.id === grid.scope.id) return grid;
    return gridFor(of.scope, of.names, of.ordered);
  }
  found = path.match(/^\/api\/v1\/environments\/([^/]+)\/pods\/([^/]+)\/use$/);
  if (found) return useFor(found[1], { kind: 'pod', name: found[2] }, query);
  found = path.match(/^\/api\/v1\/environments\/([^/]+)\/workloads\/([^/]+)\/([^/]+)\/use$/);
  if (found) return useFor(found[1], { kind: 'workload', name: found[3], workloadKind: found[2] }, query);
  return null;
}

// --- The server ------------------------------------------------------------------

const TAG = '"stand-in"';
// A window that ended this long ago is settled, as the api reckons it.
const SETTLED_AFTER_MS = 300000;
// How it has been asked, for a check to read back at /stand-in/counts.
const counts = { keptAndSent: 0, notChanged: 0, upToNow: 0, history: 0 };

function json(response, status, body, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  response.end(body === null ? '' : JSON.stringify(body));
}

createServer((request, response) => {
  const asked = new URL(request.url, 'http://localhost');
  // The api is also answered where a Backstage proxy would put it.
  const path = decodeURIComponent(asked.pathname).replace(/^\/proxy\/dashboard-kaptain\/api\//, '/api/');
  if (path === '/stand-in/counts') return json(response, 200, counts);
  // A page with nothing on it, for a check to clear the browser's memory of
  // this site from without the dashboard starting up and asking for things.
  if (path === '/stand-in/blank') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('<!doctype html><title>blank</title>');
    return undefined;
  }

  if (path.indexOf('/api/') === 0) {
    if (path === '/api/v1/history') counts.history += 1;
    const window = /\/(timeline|use)$/.test(path);
    const ended = asked.searchParams.get('to');
    if (window && ended && Date.parse(ended) < Date.now() - SETTLED_AFTER_MS) {
      const kept = { ETag: TAG, 'Cache-Control': 'private, no-cache' };
      if ((request.headers['if-none-match'] || '') === TAG) {
        counts.notChanged += 1;
        response.writeHead(304, kept);
        response.end();
        return undefined;
      }
      counts.keptAndSent += 1;
      return json(response, 200, api(path, asked.searchParams), kept);
    }
    if (window) counts.upToNow += 1;
    const answer = api(path, asked.searchParams);
    return json(response, answer ? 200 : 404, answer || { error: 'the stand-in has nothing at that path' });
  }

  let file = join(site, normalize(path));
  if (file.indexOf(site) !== 0 || !existsSync(file) || statSync(file).isDirectory()) file = join(site, 'index.html');
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(readFileSync(file));
  return undefined;
}).listen(Number(port), host, () => console.log('stand-in listening at http://' + host + ':' + port + '/'));
