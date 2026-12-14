# Building

## Requirements

Node 20 or newer, npm and git. The build downloads nothing but npm packages
and the two source repositories.

## Fetching sources

`scripts/fetch-sources.sh` checks out the folders the build needs, at pinned
commits, into `vendor/`. It uses sparse, blobless git fetches, so only those
folders are downloaded.

```sh
sh scripts/fetch-sources.sh            # kose_seer_ce only (about 280 MB)
sh scripts/fetch-sources.sh --reseer   # also Reseer's gameres/root (35,464 files, several GB)
```

| Variable | Default |
| --- | --- |
| `KOSE_REPO` | `https://github.com/wangyenshu/kose_seer_ce.git` |
| `KOSE_COMMIT` | `de8f781677139d04d42751acb1233480f69888db` |
| `RESEER_REPO` | `https://github.com/wangyenshu/Reseer.git` |
| `RESEER_COMMIT` | `674f0f116cbe1c6273316d5ca7507eb20131bba7` |
| `RESEER_PATHS` | `gameres/root` |

The Reseer commit is `29bf4ac` (the one kose's `client/asset-cache.cjs`
verifies its downloads against, also in `hex3f/Reseer`) plus client files
recovered from Taomee's CDN: 62 in `fe0ebe0` and 52 throw-item icons in
`674f0f1`, listed in Reseer's `CDN_RECOVERED.md`. Only `wangyenshu/Reseer`
has these commits.

kose's `.gitattributes` marks `*.png` for Git LFS, but its client images were
committed as ordinary files. The script turns the LFS filter off during
checkout so git-lfs does not print a warning for each of them.

From kose_seer_ce it takes `deploy/baseline/app/dist`, `app/config`,
`app/package.json`, `app/package-lock.json` and `deploy/baseline/client`.
`app/package.json` matters to the build: it marks kose's compiled server as
CommonJS (see Troubleshooting).

Running the script again on an existing checkout only adds what is missing.
If `vendor/kose` is a symbolic link to a checkout of your own, the script
leaves it alone.

## Building

```sh
node scripts/build.mjs [options]
```

| Option | Effect |
| --- | --- |
| `--kose DIR` | kose_seer_ce checkout to use. Default `vendor/kose`. |
| `--client DIR` | Client folder to use instead of kose's `deploy/baseline/client/overlay`. |
| `--reseer DIR` | Reseer `gameres/root` to copy onto the site. Default `vendor/reseer/gameres/root`, used if it exists. |
| `--remote URL` | Where the service worker fetches game files the site does not have. Default `https://raw.githubusercontent.com/wangyenshu/Reseer/<commit>/gameres/root/`. |
| `--no-remote` | Fetch nothing at run time. Missing files return 404. |
| `--exclude a,b` | Leave out top-level folders of game files. |
| `--out DIR` | Output folder. Default `dist`. |

The build writes:

| Path | Contents |
| --- | --- |
| `index.html`, `style.css`, `boot.js`, `config.js`, `sw.js` | The page |
| `server.js`, `sql-wasm.wasm` | kose's server bundled for the browser, and SQLite |
| `server/config.json` | kose's `app/config` folder as one file |
| `ruffle/` | Ruffle 0.7.1 |
| `fonts/` | The display font, split by character range |
| game files | Reseer's `gameres/root` if present, with the client folder copied over it |
| `files.json` | Every file on the site, read by the service worker |

Builds are reproducible: the same sources give the same `server.js`.

kose's compiled server requires `GameServer/Game/Map/BeidouSeals.js`, which is
not in its repository. The build prints a note about it and replaces the file
with one that throws when loaded, which is what Node does on a kose server.

## Page settings

`web/config.js` is copied into `dist/config.js` after the build's own values.

| Setting | Meaning |
| --- | --- |
| `mode` | Mode selected when the page opens: `inpage` (单机模式) or `online` (联机模式). |
| `onlineUrl` | Server address filled in for 联机模式. |
| `logLevel` | Log level of the in-page server: `debug`, `info`, `warn` or `error`. |

The page remembers the last mode and server address in `localStorage`.

## Using your own client

```sh
node scripts/build.mjs --client /path/to/client
```

The folder takes the place of kose's `deploy/baseline/client/overlay` and has
the same layout: `Client.swf`, `login/`, `dll/`, `config/`, `module/`,
`resource/` and so on. It is copied over Reseer's files, so it only needs the
files that differ from Reseer.

The client must connect to `127.0.0.1:9999` (set in `ip.txt` and
`config/ServerR.xml`), as kose's does. If yours uses another port, change
`GAME_PORT` in `web/boot.js`.

## A self-contained build

By default the site carries kose's client files (about 160 MB) and the service
worker fetches the rest from Reseer on GitHub as the game asks for them. To
build a site that needs nothing from GitHub at run time:

```sh
sh scripts/fetch-sources.sh --reseer
node scripts/build.mjs --no-remote
```

The result is several GB. See [DEPLOY.md](DEPLOY.md) for where it can be
hosted.

## Running locally

```sh
node scripts/serve.mjs [--port 8080] [--base /seer-revival/] [--dir dist]
```

`--base` serves the site under a sub-path, as a GitHub project site is. Open
the page from `127.0.0.1`, `localhost` or an `https` address: the page needs a
service worker, and browsers allow service workers only there.

## Testing

```sh
node scripts/smoke.mjs [--chrome /path/to/chrome]
```

Needs the `playwright` package, which is not a dependency of this repository.
The script serves `dist/` under `/seer-revival/` and:

1. checks that the service worker controls the page;
2. starts the in-page server, registers an account and logs in through the
   in-page socket;
3. reloads and checks the save is still there;
4. opens the page in 单机模式 and saves a screenshot to `work/smoke.png`.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| The page shows 启动失败：exports is not defined | `server.js` was built with kose's files treated as ES modules. This happens when `vendor/kose/deploy/baseline/app/package.json` is missing (checkouts made before it was added to the fetch script) and a `package.json` above it sets `"type": "module"`. Run `sh scripts/fetch-sources.sh` again, then rebuild. The build now stops with an error in this case instead of producing a broken `server.js`. |
| The build stops with "CommonJS files were bundled as ES modules" | The same cause, caught at build time. |
| The page warns that the service worker is not enabled | The page was opened from an address other than `127.0.0.1`, `localhost` or `https`. A site served from a domain root with Reseer included works without it; a sub-path or remote game files need it. |
| `python3 -m http.server` serves the page but the service worker does not register (Windows) | Windows may map `.js` to `text/plain`, which browsers refuse for service workers. Use `node scripts/serve.mjs --dir dist`. |
