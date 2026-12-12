# Implementation

## Overview

```
index.html, style.css, boot.js     the page
 ├── sw.js                         service worker
 ├── server.js                     kose's game server, bundled for the browser (单机模式 only)
 └── ruffle/                       Ruffle, running Client.swf
       Client.swf connects to 127.0.0.1:9999
       Ruffle's socketProxy turns that into a WebSocket:
         单机模式  ws://in-page.seer.invalid/9999, answered inside the page
         联机模式  the address the player entered, normally ws-bridge.mjs
```

## What differs from upstream

No file of kose_seer_ce or Reseer is edited. kose's compiled server
(`deploy/baseline/app/dist`), its config and its client SWFs are used as they
are. The differences are all in this repository:

- The page (`web/`) replaces kose's `client/index.html`. It keeps kose's Ruffle
  setup (scaling, the IME fix, the trackpad wheel fix and the functions the
  client calls through ExternalInterface) and adds the mode choice, save
  export and import, and paths relative to the site folder.
- In 单机模式, registration does not need an invitation code. Two methods are
  replaced at run time in `src/browser/entry.cjs` (`openRegistration`):
  `InvitationRepository.Register` accepts any address, and
  `LoginManager.HandleEmailLogin` creates the account when an unknown address
  logs in, with the password the player typed.
- `register.html`, which kose's page uses for invitation registration, gets
  one script line added at build time. It sends its WebSocket to the server
  address chosen on the start page instead of `<origin>/socket`.

## The page

`web/boot.js`:

1. registers the service worker and waits until it controls the page;
2. shows the launch panel; the last mode and server address are kept in
   `localStorage`;
3. in 单机模式, loads `server.js` and starts the server before Ruffle;
4. creates the Ruffle player with `socketProxy` set for `127.0.0.1:9999` and
   loads `Client.swf` with the site folder as its base URL.

The game window keeps the client's 960×560 shape and scales to fit, or stays
at 1:1 when 画面 is set to 原始大小. On screens narrower than 720 px the
launch panel sets the window's height until the game starts.

`window.openSeerGuide`, called by the client, opens the guide in a new tab, or
in a frame on the page if the browser blocks the tab.

## The service worker

`web/sw.js` handles three kinds of requests.

Absolute paths. The client's SWFs ask for paths such as `/ip.txt`,
`/config/ServerR.xml` and `/resource/...`, as they did on the original server
root. On a project site the game lives under `/<repo>/`, so the worker answers
these from the site folder. A service worker sees every request from a page it
controls, including requests outside its scope, which is what makes this work.

Remote game files. `files.json` lists every file on the site. A game file
that is not listed is fetched from the `remote` URL given at build time and
stored in Cache Storage under a name that includes the Reseer commit. This is
the same lazy loading kose's `client/asset-cache.cjs` does on its server,
moved into the browser. With `--no-remote` the worker fetches nothing from
other sites.

The guide's account data. The guide page asks `/api/guide/account?uid=`,
which kose's `client/server.cjs` answers from its database. Here the worker
asks the open game tab over a `MessageChannel`, and the tab answers from the
in-page database (`SeerServer.guideAccount`). In 联机模式 there is no local
database, so the guide shows no account data.

## The in-page server

`src/browser/entry.cjs` is bundled by esbuild into `dist/server.js`, together
with kose's `app/dist`. Node's built-in modules are replaced through esbuild
aliases (`scripts/build.mjs`):

| Module | Replacement |
| --- | --- |
| `fs` | `shim/fs.js`: an in-memory file system. `server/config.json` is mounted at `/app/config` before kose's modules load, because many of them read `server.json` when they load. |
| `net` | `shim/net.js`: `createServer` registers a port; `connectInPage` gives the server a Node-style socket. |
| `better-sqlite3` | `shim/better-sqlite3.cjs`: the same API on sql.js (SQLite compiled to WebAssembly). |
| `crypto` | `shim/crypto.js`: synchronous MD5, SHA-1 and SHA-256, plus `randomBytes`, `randomInt`, `randomUUID`, `timingSafeEqual`. |
| `async_hooks` | `shim/async_hooks.js`: see Known limits. |
| `process`, `Buffer` | `shim/process.js` and the `buffer` package, injected into every module. |
| `path`, `events`, `string_decoder` | npm packages `path-browserify`, `events`, `string_decoder`. |
| `http`, `express`, `mysql2`, `nodemailer`, `readline` and others | `shim/empty.cjs`: requiring works, using them throws. Only the GM panel, the proxy, MySQL, mail and the console use them. |

`process.versions` has no `node` entry. With one, sql.js takes the page for
Node and fails.

Start-up follows `dist/index.js`: initialise the database, run the
migrations, load the battle effects, register and load the game config, start
`GameServer`. It takes about one second.

`src/browser/sockets.js` replaces the page's `WebSocket` constructor for the
in-page URL only. Ruffle creates its sockets with the global constructor, so
its connection reaches the in-page server; any other URL gets a real
WebSocket. Messages are delivered asynchronously, as a real socket's would be.

## Saves

The server's SQLite database is kept in IndexedDB (database `seer-revival`,
key `seer.db`). The sqlite shim exports the database 1.5 seconds after a
write, never inside a transaction, and when the page is hidden or closed.
sql.js's `export()` reopens the database, which resets pragmas, so the shim
applies them again afterwards.

The export is an ordinary SQLite file with kose's schema. 导出存档文件
downloads it and 导入存档文件 replaces it.

Only one tab can run 单机模式 at a time. The tab holds a Web Lock
(`seer-revival-inpage`); a second tab shows a message instead of starting a
second server that would overwrite the first one's save.

## Known limits

- `GameServer/Game/Map/BeidouSeals.js` is required by kose's code but missing
  from its repository. One collection-status query and one battle-reward
  check fail when they reach it, in the page as on a kose server.
- Browsers have no asynchronous context, so `AsyncLocalStorage` cannot follow
  `await`. The shim keeps the store from `run()` until the work it started has
  finished. kose uses it only to put request ids in NONO workflow replies;
  with one player's requests handled in turn, the ids are correct.
- The GM web panel, the proxy server and mail are not available in the page.
