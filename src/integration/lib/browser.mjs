// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// A browser to drive, for the checks: Chrome, with no window, told what to
// do over its own debugging protocol. Nothing is installed for it: node has
// the WebSocket it speaks through, and Chrome is whatever is on the machine.
//
//   const page = await open({ width: 390, height: 780, phone: true });
//   await page.fresh('/pipelines/shop');
//   const wide = await page.evaluate(`document.body.clientWidth`);
//   await page.close();

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.INTEGRATION_BASE_URL || 'http://127.0.0.1:8870';
const SHOTS = process.env.INTEGRATION_SHOTS_DIR || '';

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Where Chrome is. Named in INTEGRATION_CHROME, or found where it usually is.
function chrome() {
  const named = process.env.INTEGRATION_CHROME;
  if (named) return named;
  const usual = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  const found = usual.filter((path) => existsSync(path))[0];
  if (!found) throw new Error('No Chrome found: name one in INTEGRATION_CHROME');
  return found;
}

// A free port is asked for by giving none: Chrome says which it took.
async function debuggingAddress(process, profile) {
  for (let tries = 0; tries < 100; tries++) {
    await sleep(100);
    const said = join(profile, 'DevToolsActivePort');
    if (existsSync(said)) {
      const port = readFileSync(said, 'utf8').split('\n')[0].trim();
      if (port) return 'http://127.0.0.1:' + port;
    }
    if (process.exitCode !== null) break;
  }
  throw new Error('Chrome did not start');
}

export async function open(size = { width: 1500, height: 1000, phone: false }) {
  const profile = mkdtempSync(join(tmpdir(), 'dashboard-kaptain-integration-'));
  const browser = spawn(
    chrome(),
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'],
    { stdio: 'ignore' },
  );
  const address = await debuggingAddress(browser, profile);
  let target;
  for (let tries = 0; tries < 50 && !target; tries++) {
    try {
      target = (await (await fetch(address + '/json')).json()).filter((each) => each.type === 'page')[0];
    } catch {
      // Not answering yet.
    }
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('Chrome opened no page');

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, failed) => {
    socket.addEventListener('open', done);
    socket.addEventListener('error', failed);
  });
  let sent = 0;
  const waiting = new Map();
  // What the page itself threw: a check that passes over these proves little.
  const problems = [];
  // Every request the page made, as its address and how it was answered.
  let requests = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      problems.push((details.exception && details.exception.description) || details.text);
    }
    if (message.method === 'Network.responseReceived') {
      requests.push({ url: message.params.response.url, status: message.params.response.status });
    }
    if (message.method === 'Network.loadingFailed') requests.push({ url: '', status: 0 });
  });
  const send = (method, params = {}) =>
    new Promise((done) => {
      const id = ++sent;
      waiting.set(id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  async function evaluate(expression) {
    const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (answer.result.exceptionDetails) {
      const details = answer.result.exceptionDetails;
      throw new Error('Could not evaluate in the page: ' + ((details.exception && details.exception.description) || details.text) + '\n' + expression.slice(0, 200));
    }
    return answer.result.result ? answer.result.result.value : undefined;
  }

  const mouse = (type, x, y, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  const touch = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points });

  // The middle of the first thing a selector finds that is shown, or null.
  async function where(selector) {
    return JSON.parse(
      await evaluate(`(() => {
        const shown = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((each) => getComputedStyle(each).display !== 'none' && each.getBoundingClientRect().width > 0)[0];
        if (!shown) return 'null';
        const box = shown.getBoundingClientRect();
        return JSON.stringify({ x: box.left + box.width / 2, y: box.top + box.height / 2, left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height });
      })()`),
    );
  }

  const page = {
    problems,
    evaluate,
    where,

    async size(next) {
      await send('Emulation.setDeviceMetricsOverride', { width: next.width, height: next.height, deviceScaleFactor: next.phone ? 2 : 1, mobile: !!next.phone });
      await send('Emulation.setTouchEmulationEnabled', { enabled: !!next.phone, maxTouchPoints: 1 });
    },

    // To an address under the stand-in, and time for the page to read and draw.
    async goto(path, settle = 2200) {
      requests = [];
      await send('Page.navigate', { url: BASE + path });
      await sleep(settle);
    },

    // The same, with nothing remembered from any visit before: the page
    // keeps the reader's choices in the browser, and a check wants its own.
    // They are cleared from an empty page the stand-in has for it, which is
    // the same site as far as the browser goes and asks the api for nothing.
    async fresh(path, settle = 2200) {
      await send('Page.navigate', { url: BASE + '/stand-in/blank' });
      await sleep(250);
      await evaluate('localStorage.clear()');
      await page.goto(path, settle);
    },

    async reload(settle = 2200) {
      requests = [];
      await send('Page.reload', {});
      await sleep(settle);
    },

    // What the page has asked for since it was last sent somewhere.
    requests: () => requests.slice(),
    forget() {
      requests = [];
    },

    // Addresses the page is not to reach, as patterns. None lets all through.
    block: (patterns) => send('Network.setBlockedURLs', { urls: patterns }),

    async click(x, y, settle = 500) {
      await mouse('mousePressed', x, y, 1);
      await mouse('mouseReleased', x, y, 0);
      await sleep(settle);
    },

    // Press the first thing a selector finds that is shown. False if nothing is.
    async press(selector, settle = 500) {
      const at = await where(selector);
      if (!at) return false;
      await page.click(at.x, at.y, settle);
      return true;
    },

    async drag(fromX, toX, y, settle = 700) {
      await mouse('mousePressed', fromX, y, 1);
      for (let step = 1; step <= 8; step++) {
        await mouse('mouseMoved', fromX + ((toX - fromX) * step) / 8, y, 1);
        await sleep(25);
      }
      await mouse('mouseReleased', toX, y, 0);
      await sleep(settle);
    },

    // A finger put down, moved and lifted. Only on a page sized as a phone.
    async swipe(fromX, fromY, toX, toY, settle = 700) {
      await touch('touchStart', [{ x: fromX, y: fromY }]);
      for (let step = 1; step <= 8; step++) {
        await touch('touchMove', [{ x: fromX + ((toX - fromX) * step) / 8, y: fromY + ((toY - fromY) * step) / 8 }]);
        await sleep(25);
      }
      await touch('touchEnd', []);
      await sleep(settle);
    },

    async key(name, code) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: code });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: code });
      await sleep(400);
    },

    // Give an input a value as a person typing it would, so the page hears.
    setValue: (selector, index, value) =>
      evaluate(`(() => {
        const input = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((each) => getComputedStyle(each).display !== 'none' && each.getBoundingClientRect().width > 0)[${index}];
        if (!input) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`),

    // A picture of the page as it stands, kept if anywhere to keep it was
    // named. Returns where, or an empty string.
    async shot(name) {
      if (!SHOTS) return '';
      await sleep(300);
      const taken = await send('Page.captureScreenshot', { format: 'png' });
      mkdirSync(SHOTS, { recursive: true });
      const file = join(SHOTS, name + '.png');
      writeFileSync(file, Buffer.from(taken.result.data, 'base64'));
      return file;
    },

    async close() {
      socket.close();
      browser.kill();
      await sleep(200);
      rmSync(profile, { recursive: true, force: true });
    },
  };

  await page.size(size);
  return page;
}

// Run a check's body against a browser, and close the browser whatever
// becomes of it.
export async function withPage(size, body) {
  const page = await open(size);
  try {
    await body(page);
  } finally {
    await page.close();
  }
}
