# Dashboard Kaptain UI Components

The dashboard's grid and detail views as a React package, shared by the standalone site and the Backstage plugin.


## What Is in It

One component, `Dashboard`, is the whole page: tabs, toolbar, grid, detail,
key, time bar and the two sheets. It reads the dashboard api itself and keeps
what the reader has chosen. Its parts and the functions under them are
exported too, for a host that lays the page out its own way.

```tsx
import { Dashboard } from 'dashboard-kaptain-ui-components';
import 'dashboard-kaptain-ui-components/style.css';

<Dashboard apiBaseUrl="" />
```

It fills the height its container gives it, and scrolls the grid inside
itself. Every style rule is under one root class, `dk-root`, so it can sit
inside another page.

| Prop            | What it is for                                                                 |
|-----------------|--------------------------------------------------------------------------------|
| `apiBaseUrl`    | Whatever comes before `/api`. Empty when the api is on the page's own origin   |
| `fetch`         | A host's own fetch, where requests need its credentials                        |
| `theme`         | `light` or `dark`, set by a host with its own setting. Left out, the reader chooses |
| `initialView`   | Where to start: tab, moment, priority rule, view, sort and filter              |
| `onViewChange`  | Called when any of those change, so a host can keep them in its address        |
| `title`         | The heading. `null` leaves heading and logo out                                |
| `storageKey`    | The name choices are remembered under in the browser. `null` remembers nothing |
| `pollSeconds`   | How often now is read again. Default 15                                        |

The api has already judged everything. Nothing here decides a status or a
priority: it lays out what the api said, and adds up what the api leaves to
the reader, such as a product's resources.

The documents it reads are those of
[spec-dashboard-kaptain-api](https://github.com/kube-kaptain/spec-dashboard-kaptain-api).
`src/package/src/types.ts` follows those schemas by hand.


## How It Is Published

Not to npm. The build packs the package and puts it, alone, in an image:

```
ghcr.io/kube-kaptain/dashboard/dashboard-kaptain-ui-components:<version>
  /dashboard-kaptain-ui-components.tgz
```

A build that uses it copies the file out of a container that is made and
never started, and unpacks it into its own `node_modules`. The standalone
site and the Backstage plugin both do this in their `preDockerPrepare` hook.

React is a peer dependency, 18 or 19. Nothing else is needed at runtime.


## Dependencies and Their Age

The build is done by
[layerset-node-pnpm-build](https://github.com/kube-kaptain/layerset-node-pnpm-build):
pnpm, in a pinned image, natively, before the image build.

- **Nothing younger than two weeks is used.** The builder image sets pnpm's
  minimum release age, and pnpm checks the lockfile against the registry
  before it installs anything from it.
- **No install scripts are run.**
- **`kaptain-out/node-pnpm-update-lock.bash` writes the lockfile.** Run it
  by hand when `package.json` changes. A build puts it there.


## Layout

```
src/
  package/
    src/                 # The components
      components/        # Grid, Detail, Chrome, Sheets, TimeBar, TimeGraph, Metrics, UseGraph
      table.ts           # A grid answer turned into rows and cells
      rows.ts            # Which rows show, in what order, and what cells say
      style.css
    test/                # Run with node's own test runner
      fixtures/          # The spec's full examples, and real answers from the api
  integration/           # Checks in a real browser, run by hand: see its README
  docker/Dockerfile
.github/bin/
  test-docker-image.bash # Hook: the image holds the package, and only it
```
