// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// What the checks read off the page and do to it, in one place: how the
// time bar is laid out and what it says, the metrics view, and the few
// things every check does (open a detail, find the graph).

// The screens the page is looked at on.
export const SIZES = {
  desktop: { width: 1500, height: 1000, phone: false },
  laptop: { width: 1100, height: 800, phone: false },
  sideways: { width: 780, height: 390, phone: true },
  phone: { width: 390, height: 780, phone: true },
  small: { width: 360, height: 740, phone: true },
};

// The shop tab, with the grid as workloads: one row each, and many of them.
export const SHOP = '/pipelines/shop?view=workloads';

// The time bar as it stands. Places across are in pixels from the screen's
// left. What is hidden is left out of everything.
//
//   high, top   how tall the bar is, and how far down the screen it starts
//   shown       its controls that are showing, by their class
//   clashes     pairs of those controls that lie over one another
//   lines       how many lines its buttons and the moment shown are on
//   travel      from where to where the slider's thumb can be: [left, right]
//   graph       from where to where the graph over it runs, or null
//   cursor      how far along the graph the line at the moment shown is, 0 to 1
//   marks       what each mark under the slider says, left to right
//   overlaps    pairs of neighbouring marks that run into one another
//   outside     marks that hang outside the slider's own width
//   track       what the tracking button says
//   asOf        what the bar says the moment shown is
//   ends        what the window's two ends are named as, where they show
//   menu        whether the menu is open
//   zoomOut     whether the way back to the whole of history shows on the bar
//   deploys     how many deploy marks the graph has
//   says        the words over the graph
//   query       the page's address, after the path
const BAR = `(() => {
  const shown = (each) => !!each && getComputedStyle(each).display !== 'none' && each.getBoundingClientRect().width > 0;
  const box = (each) => { const r = each.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
  const bar = document.querySelector('.timebar');
  if (!bar) return 'null';
  const slider = box(document.querySelector('.dk-time'));
  const ticks = [...document.querySelectorAll('.time-tick')].filter(shown)
    .map((each) => ({ ...box(each), text: [...each.children].filter(shown).map((child) => child.innerText).join('') || each.innerText }))
    .sort((a, b) => a.left - b.left);
  let overlaps = 0;
  for (let index = 1; index < ticks.length; index++) if (ticks[index].left < ticks[index - 1].right - 0.5) overlaps++;
  const outside = ticks.filter((tick) => tick.left < slider.left - 0.5 || tick.right > slider.right + 0.5).length;
  const pieces = [...document.querySelectorAll('.track-btn, .step-pick, .scale-flip, .menu-btn, .time-as-of, .zone-pick, .time-ends, .shift-btn, .time-rail > .zoom-out')].filter(shown);
  const boxes = pieces.map(box);
  let clashes = 0;
  for (let one = 0; one < boxes.length; one++) for (let other = one + 1; other < boxes.length; other++) {
    const a = boxes[one], b = boxes[other];
    if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) clashes++;
  }
  const row = [...document.querySelectorAll('.time-buttons, .time-as-of')].filter(shown).map(box);
  const narrow = getComputedStyle(document.querySelector('.menu-btn') || bar).display !== 'none' && !!document.querySelector('.menu-btn');
  const lines = narrow ? new Set(row.map((each) => Math.round((each.top + each.bottom) / 24))).size : 1;
  const plot = document.querySelector('.tg-plot');
  // The bar's own: the graphs of use have a line at the moment shown as well.
  const cursor = document.querySelector('.tg-plot .tg-cursor');
  const plotBox = plot ? plot.getBoundingClientRect() : null;
  const said = document.querySelector('.tg-said');
  const menu = document.querySelector('.time-menu');
  return JSON.stringify({
    high: Math.round(bar.getBoundingClientRect().height),
    top: Math.round(bar.getBoundingClientRect().top),
    barLeft: Math.round(bar.getBoundingClientRect().left),
    barRight: Math.round(bar.getBoundingClientRect().right),
    shown: pieces.map((each) => each.className.split(' ')[0] + (each.disabled ? '(off)' : '')),
    clashes,
    lines,
    narrow,
    travel: [Math.round(slider.left + 8), Math.round(slider.right - 8)],
    sliderWide: Math.round(slider.right - slider.left),
    graph: plotBox ? [Math.round(plotBox.left), Math.round(plotBox.right)] : null,
    cursor: plotBox && cursor ? (cursor.getBoundingClientRect().left + 1 - plotBox.left) / plotBox.width : null,
    marks: ticks.map((tick) => tick.text),
    overlaps,
    outside,
    track: document.querySelector('.track-btn').innerText,
    asOf: document.querySelector('.dk-time-label').innerText,
    ends: [...document.querySelectorAll('.time-end input')].filter(shown).map((each) => each.value),
    menu: shown(menu),
    zoomOut: shown(document.querySelector('.time-rail > .zoom-out')),
    deploys: document.querySelectorAll('.tg-mark').length,
    says: said ? said.innerText.replace(/\\s+/g, ' ').trim() : '',
    query: decodeURIComponent(location.search),
  });
})()`;

export async function bar(page) {
  return JSON.parse(await page.evaluate(BAR));
}

// One value from the page's address, or null.
export function asked(state, name) {
  const found = new URLSearchParams(state.query).get(name);
  return found === null ? null : found;
}

// Where the graph over the time bar is: its left edge, its width, and a
// height across it that misses the deploy marks' heads.
export async function graph(page) {
  const at = await page.where('.tg-plot');
  return at ? { left: at.left, width: at.width, y: at.top + 14 } : null;
}

// Press the first cell on screen, for its detail. On a phone the page is
// wider than the screen, and the cells are a scroll to the right.
export async function openDetail(page, column = 0) {
  const cell = JSON.parse(
    await page.evaluate(`(() => {
      const wide = document.querySelector('.dk-wide');
      if (wide && window.innerWidth < 700) wide.scrollLeft = 320;
      const rows = [...document.querySelectorAll('.grid tbody tr')].filter((row) => row.querySelectorAll('td .pill').length > ${column});
      const root = document.querySelector('.dk-root');
      const fits = (row) => { const box = row.getBoundingClientRect(); const bar = document.querySelector('.timebar').getBoundingClientRect(); return box.top > 120 && box.bottom < bar.top - 8; };
      let row = rows.filter(fits)[0];
      if (!row && rows[1]) { root.scrollTop += rows[1].getBoundingClientRect().top - 140; row = rows[1]; }
      if (!row) return 'null';
      const box = row.querySelectorAll('td .pill')[${column}].getBoundingClientRect();
      return JSON.stringify({ x: box.left + 20, y: box.top + box.height / 2 });
    })()`),
  );
  if (!cell) return false;
  await page.click(cell.x, cell.y, 600);
  await page.evaluate(`(() => { const wide = document.querySelector('.dk-wide'); if (wide) wide.scrollLeft = 0; })()`);
  return (await page.where('.stage .detail')) !== null;
}

// The metrics view as it stands, or null if it is not open.
//
//   head       the words at its top
//   box        where it is: [left, top, right, bottom]
//   pageHidden whether the page it stands in place of is out of sight
//   graphs     each graph: its name, the words over it, where its plot is,
//              how many runs of readings are drawn, and how far along the
//              line at the moment shown is
//   detail     where the detail under the graphs is, or null where it is not shown
//   scrolls    whether there is more of it than fits
//   zoomOut    whether the way back to the whole of history is beside its X
const METRICS = `(() => {
  const view = document.querySelector('.metrics');
  if (!view) return 'null';
  const edges = (each) => { const r = each.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
  const scroll = view.querySelector('.metrics-scroll');
  const detail = view.querySelector('.metrics-detail');
  return JSON.stringify({
    head: view.querySelector('.metrics-head').innerText.replace(/\\s+/g, ' ').trim(),
    box: edges(view),
    pageHidden: getComputedStyle(document.querySelector('.dk-wide')).display === 'none',
    graphs: [...view.querySelectorAll('.ug')].map((each) => {
      const plot = each.querySelector('.ug-plot').getBoundingClientRect();
      const cursor = each.querySelector('.tg-cursor').getBoundingClientRect();
      return {
        name: each.querySelector('.ug-name').innerText,
        says: each.querySelector('.ug-said').innerText.replace(/\\s+/g, ' ').trim(),
        plot: [Math.round(plot.left), Math.round(plot.top), Math.round(plot.right), Math.round(plot.bottom)],
        runs: each.querySelectorAll('.ug-line-use').length,
        cursor: (cursor.left + 1 - plot.left) / plot.width,
      };
    }),
    none: (view.querySelector('.metrics-none') || {}).innerText || '',
    detail: detail && getComputedStyle(detail).display !== 'none' ? edges(detail) : null,
    scrolls: scroll.scrollHeight > scroll.clientHeight + 1,
    zoomOut: !!view.querySelector('.metrics-tools .zoom-out'),
  });
})()`;

export async function metrics(page) {
  return JSON.parse(await page.evaluate(METRICS));
}

// Open the detail of a cell and the graphs of its use. False if either
// would not open.
export async function openMetrics(page) {
  if (!(await openDetail(page))) return false;
  if (!(await page.press('.stage .detail-metrics', 1200))) return false;
  return (await metrics(page)) !== null;
}

// How the stand-in has been asked for windows and for history, so far.
export async function counts() {
  const base = process.env.INTEGRATION_BASE_URL || 'http://127.0.0.1:8870';
  return (await fetch(base + '/stand-in/counts')).json();
}

export const near = (one, other, within = 1) => Math.abs(one - other) <= within;
