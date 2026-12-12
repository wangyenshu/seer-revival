# seer-revival

The early 赛尔号 client from [kose_seer_ce](https://github.com/wangyenshu/kose_seer_ce),
packaged as a static website. The client runs in [Ruffle](https://ruffle.rs).
The kose game server runs either inside the page (单机模式, saves kept in the
browser) or on your own machine, reached over a WebSocket (联机模式). Game
files come from [Reseer](https://github.com/wangyenshu/Reseer) at a pinned
commit.

The structure follows [aola-revival-src](https://github.com/wangyenshu/aola-revival-src):
a server emulator in the page, a socket shim for Ruffle, a service worker for
the game's URLs, and a static build for GitHub Pages.

## Status

Tested in Chrome, served under a sub-path as a GitHub project site:

- 单机模式: login with a new address creates the account; robot creation,
  server list, the ship's intro and the first map load; the save survives a
  reload.
- 联机模式: a kose server behind `scripts/ws-bridge.mjs` accepted an
  invitation registration, refused the same code a second time, and accepted
  the login; the page reached robot creation.

Gameplay beyond the first map has not been tested here. It runs kose's server
code unchanged, so it should behave as kose does.

## Quick start

Requires Node 20 or newer and git.

```sh
npm ci
sh scripts/fetch-sources.sh
npm run build
npm run serve
```

Open http://127.0.0.1:8080/, choose 单机模式 and 进入游戏, then log in with any
email address and password.

## Documentation

| File | Contents |
| --- | --- |
| [docs/BUILD.md](docs/BUILD.md) | Fetching sources, build options, using your own client, a self-contained build, testing |
| [docs/DEPLOY.md](docs/DEPLOY.md) | GitHub Pages and other static hosts, size limits, private repositories |
| [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md) | Running the kose server for 联机模式: setup, invitations, the WebSocket bridge, TLS |
| [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md) | How the page, service worker and in-page server work; differences from upstream; known limits |

## Repository layout

```
web/          the page: index.html, style.css, boot.js, config.js, sw.js
src/browser/  the in-page server: entry point, socket shim, IndexedDB store, Node module shims
scripts/      fetch-sources.sh, build.mjs, serve.mjs, ws-bridge.mjs, smoke.mjs
docs/         documentation
.github/      the workflow that builds the site and pushes it to the gh-pages branch
```

`vendor/` (fetched sources) and `dist/` (the built site) are not committed.

## Licence and credits

The code in this repository is AGPL-3.0 (see LICENSE), as is kose_seer_ce,
whose compiled server it bundles. The game, its client files and its artwork belong to
淘米 (Taomee). This repository contains none of them; the build fetches them.

The page's display font is 站酷庆科黄油体 (ZCOOL QingKe HuangYou, SIL Open Font
License), from @fontsource. Other dependencies: Ruffle, sql.js, esbuild,
buffer, events, path-browserify, xml2js, ws.
