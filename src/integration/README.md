# Integration Checks

The components run in a real browser, on a page of their own, against a
stand-in for the api.

The tests in `src/package/test` render the components to text and test what
they work out. That is fast and is part of the build, but text has no width.
Whether two buttons lie over one another on a phone, whether the graph lines
up with the slider under it, what a finger dragged across the graph does, and
what the page asks the api for and when: none of that is there to be seen
until a browser lays the page out and something presses on it. These checks
are where that is found.

They are not part of the build. Run them by hand when a change touches how
the page is laid out, what it does when pressed, or what it reads.


## What It Needs

- A build of the package, run once (`kaptain build`). The page is built from
  the source as it stands, but with the esbuild and React that build
  installed, and in the image it ran in.
- `podman` or `docker` on the host, to build the page in. Set
  `CONTAINER_RUNTIME` to choose between them. The container has no network.
- `node` 22 or later on the host. It runs the stand-in and drives the browser.
- Chrome or Chromium on the host. It is found where it usually is; name it in
  `INTEGRATION_CHROME` if it is somewhere else. It runs with no window, on a
  profile of its own that is removed afterwards.

Nothing is installed for any of this, on the host or in the repo.


## Running It

From the root of the repo:

```bash
# Everything: build the page, start the stand-in, every check, stop the stand-in
src/integration/run

# One check, or a few, by name, with or without the number in front
src/integration/run window
src/integration/run 10-time-bar-layout metrics

# Pictures of the page in its main states on each screen, with nothing checked
src/integration/run shots

# Serve the page until stopped, to look at by hand
src/integration/run demo
```

It exits 0 when everything passed and 1 when anything did not.

A full run takes about three minutes, most of it waiting for the page to
settle after each thing done to it. Building the page takes a couple of
seconds, so a change to the source is looked at straight away: no build of the
package in between.

Each check prints `PASS` or `FAIL` with how long it took. A failed one prints
what did not hold and what it got instead. Some print figures as well, which
are for reading and are not a pass or a fail:

```
The page is built
PASS  10-time-bar-layout (53s)
      desktop: bar 125 high, slider 963 wide, marks start / Mon 23 Nov / Mon 30 Nov / Mon 7 Dec / Mon 14 Dec / Mon 21 Dec / Mon 28 Dec / now
      phone: bar 172 high, slider 366 wide, marks start / 30 Nov / 7 Dec / 14 Dec / 21 Dec / now
PASS  20-moment-and-steps (18s)
      at a deploy the graph says: Pods 50 Score 10,040 Dev 1.5.0
PASS  60-reads (23s)
      41 days of history: read once, then kept by the browser
      a read that failed was tried again after 13 seconds

7 check(s), 0 failed.
```


## What Is Checked

| Check | What it holds the page to |
|---|---|
| `10-time-bar-layout` | On five screens and both scales, nothing on the time bar lies over anything else, its marks do not run into one another or off its ends, and the graph runs exactly as far as the slider's thumb can go. A narrow bar keeps its buttons on one line. The bar fills the screen after a sideways scroll. |
| `20-moment-and-steps` | The page opens at now and follows it. A tap on the graph holds a moment, the arrows step from one change to the next, a deploy's mark goes to the deploy and says what it was, and the tracking button goes back to now. The address says the moment all along. |
| `30-window` | A stretch of the graph marked out, by a mouse or a finger, becomes what the bar covers. The arrows at its ends move it along, naming an end sets that end, stepping out of it takes it with the moment, tracking makes it follow now, and a link to a window opens on it. A finger moved up the graph marks out nothing. |
| `40-scale-zone-and-menu` | The scale and the zone are chosen on a wide bar and behind the menu button on a narrow one, are said in the address or kept in the browser, and are remembered. The menu opens over the page on top of the bar, and shuts by its X, its button, or a tap above it. |
| `50-metrics` | The graphs of use open from a detail in the page's place, a third of the height each, on the bar's scale and window. A tap on one moves the moment in all, a drag marks out a window for all, and closing them leaves the detail as it was. |
| `60-reads` | History for the graph is read a day at a time and kept by the browser, so a reload reads none of it again. How far history goes is asked for by itself. The graph has its room before its data, and fills in when a read that failed is tried again. |
| `70-detail` | A detail opens over the bottom of the grid and over the key, and the grid keeps its height. It says so where the use it shows was read at another moment than the one asked about. |

Every check ends by holding the page to having thrown nothing.

The screens are in `lib/page.mjs`: a desktop, a laptop, a phone on its side, a
phone, and a small phone. The three phones are sized, scaled and touched as
phones.


## Looking At It By Hand

```bash
src/integration/run demo            # on this machine alone
src/integration/run demo 0.0.0.0    # from anything on the network: a phone, say
```

It says where the page is. The stand-in's answers are the same ones the
checks see: a shop pipeline of three environments with enough rows to scroll,
six weeks of history with deploys in it, and use for every pod.

`run shots` takes the same page through its main states on each screen (now,
the logarithmic scale, a detail, a window, the menu, the graphs of use) and
keeps a picture of each. It is for what a check cannot say: whether it looks
right.


## Checking A Built Site

The page built here serves no fonts, so it is drawn in whatever the machine
falls back to. To run the checks, the pictures or the demo on the components
as they are shipped, name a built site:

```bash
INTEGRATION_SITE=/path/to/a/built/site src/integration/run
```

The standalone site's build leaves one in its `kaptain-out`. A site named this
way is served as it is and nothing is built, so it does not need podman or a
build of the package, and it does not show a change to the source until that
site is built again.


## What Is Kept

Under `kaptain-out/integration/`:

- `site/`: the page as built
- `checks/<check>.log`: every line each check said, passed or not
- `shots/`: the pictures, from `run shots` and the few the checks take
- `stand-in.log`: what the stand-in said, which is little unless it failed

`kaptain-out` is wiped by a build. Copy out anything worth keeping.


## Settings

In `config.bash`, each with an environment variable to override it for one
run:

| Variable | What it is | Default |
|---|---|---|
| `INTEGRATION_PORT` | Where the stand-in listens | `8870` |
| `INTEGRATION_BUILDER_IMAGE` | The image the page is built in | The one the last build of the package ran in |
| `INTEGRATION_SITE` | A built site to look at in place of the page built here | None |
| `INTEGRATION_CHROME` | The browser to drive | Found where it usually is |


## How It Is Put Together

- `run` is the only thing to run, on bash 3.2 up. It builds the page, starts
  the stand-in, runs each script in `checks/` in turn with node, and stops the
  stand-in.
- `site/` is the page: the dashboard filling the window, with the tab in the
  address's path and the rest of the view in its query, as a host is expected
  to do. The standalone site is the real host; this is only as much of one as
  the components need to be looked at without it.
- `lib/build-site.mjs` builds it inside the container, from `src/package/src`
  as it is in the working copy, committed or not.
- `stand-in/api.mjs` serves the page and answers `/api` as
  `dashboard-kaptain-api` does, from the fixtures in
  `src/package/test/fixtures` and from figures it makes up. What it makes up
  is the same for a given moment however it is asked for, so what the page
  draws can be checked.
- `lib/browser.mjs` starts Chrome and drives it over its debugging protocol:
  go somewhere, press, drag, swipe, type, size the screen, block an address,
  take a picture, and read anything off the page.
- `lib/page.mjs` is what the checks read off the page, in one place: how the
  time bar is laid out and what it says, and the same for the graphs of use.
- `lib/checks.mjs` is how a check says what it found.


## Adding A Check

A check is a node script in `checks/`, named with a number to order it.

```js
import { open } from '../lib/browser.mjs';
import { equal, figure, finish, ok } from '../lib/checks.mjs';
import { SHOP, SIZES, bar } from '../lib/page.mjs';

const page = await open(SIZES.phone);
await page.fresh(SHOP);
const state = await bar(page);
equal(state.track, 'Tracking', 'the page opens following now');
ok(state.clashes === 0, 'nothing on the bar lies over anything else', state.clashes);
figure('the bar is ' + state.high + ' high');

finish(page);
await page.close();
```

Unlike a test, a check goes on after something does not hold, so one run says
everything that is wrong. `page.fresh` opens the page with nothing remembered
from a visit before; `page.goto` keeps what the browser holds.

A check finds things by the components' class names. Where one is renamed,
`lib/page.mjs` is the first place to look.


## What It Does Not Do

- The api is a stand-in. Its grid is the same at every moment, and nothing in
  it is stored, judged or scored. The page is not run against the real api
  here.
- A finger is Chrome's idea of one. It has found what a real phone found, but
  a real phone is still worth a look: `run demo 0.0.0.0`.
- Only Chrome. Nothing here says how Safari or Firefox lay the page out.
- It waits a fixed time for the page to settle after each thing done to it.
  On a machine under load a check can fail for being looked at too soon; run
  it again by itself before believing it.
