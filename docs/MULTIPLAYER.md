# 联机模式: running the server

In 联机模式 the page connects to a kose_seer_ce game server that you run. The
game server speaks TCP on port 9999; browsers cannot open TCP connections, so
`scripts/ws-bridge.mjs` sits in front of it and turns WebSocket connections
from the page into TCP connections.

```
page (Ruffle socketProxy) --wss--> ws-bridge.mjs --tcp--> kose game server :9999
```

The steps below were run on Linux with Node 22 against kose_seer_ce
`b8bec538`.

## kose's own documentation

kose_seer_ce has no single guide to running the server. The relevant files,
and how far they are current:

| File | Contents | Notes |
| --- | --- | --- |
| `deploy/README.md` | How the fork deploys: `deploy/baseline/` is a copy of the live server; `app/dist` is edited directly | Current |
| `deploy/baseline/app/README.md` | The original KOSE server README: install, start, GM panel | `npm run build`, `dev` and `db:migrate` need the TypeScript source, which the fork removed. `npm start` and `node dist/index.js` work. |
| `deploy/baseline/app/config/README.md` | Fields of `server.json` | The gateway, RPC and 27777 ports belong to an older design. The current server is one process on port 9999. |
| `PROJECT_MEMORY.md` | Production runs two services: the game server and a web service (`client/server.cjs`, static files and a WebSocket proxy) | Background only |
| `README.md` (root) | Release notes for game features | Not setup instructions |

`client/server.cjs` is kose's own WebSocket proxy. It accepts connections only
from the site it serves itself, so it cannot be used with a page on GitHub
Pages. `ws-bridge.mjs` does the same job with a list of allowed origins.

## 1. Install the server

From a checkout of kose_seer_ce (`scripts/fetch-sources.sh` puts one in
`vendor/kose`):

```sh
cd deploy/baseline/app
npm ci --omit=dev
```

`better-sqlite3` is compiled during install if no prebuilt binary matches
your Node version, which needs Python 3, make and a C++ compiler.

## 2. Configure

Edit `config/server.json` before the first start.

| Field | Value | Why |
| --- | --- | --- |
| `services.game.host` | `127.0.0.1` | Only the bridge, on the same machine, should reach port 9999. |
| `services.game.port` | `9999` | The port the client is built for. |
| `services.regist.mode` | `invite` | New accounts need an invitation code. The other mode, `email`, needs a mail service. |
| `services.regist.allowEmails` | `[]`, or your own addresses | Addresses listed here can register without a code. The file in the repository lists the original operator's addresses; remove them. |
| `services.gm.enabled` | `false` | The GM web panel is a separate application; leave it off unless you set it up. |
| `logging.level` | `warn` | `info` or `debug` for troubleshooting. |

## 3. Start

```sh
node dist/index.js --game
```

The first start creates `data/seer.db` and runs the database migrations. The
server is ready when it listens on port 9999. Stop it with Ctrl+C; it saves
players' data before exiting.

To keep it running, use a service manager. A minimal systemd unit:

```ini
[Unit]
Description=kose game server
After=network.target

[Service]
WorkingDirectory=/opt/kose/deploy/baseline/app
ExecStart=/usr/bin/node dist/index.js --game
Restart=on-failure
User=kose

[Install]
WantedBy=multi-user.target
```

## 4. Create invitations

```sh
node dist/invite-entry.js create --db /absolute/path/to/data/seer.db --ttl 604800
```

The database must already exist (start the server once first). The command
prints one line of JSON:

```json
{"code":"<32 hex characters>","hash":"<64 hex characters>","expiresAt":1797193305}
```

Give the `code` to one player. It works once and expires after `--ttl`
seconds. The code cannot be shown again; keep the `hash` to manage it:

```sh
node dist/invite-entry.js status --db /absolute/path/to/data/seer.db --hash <hash>
node dist/invite-entry.js revoke --db /absolute/path/to/data/seer.db --hash <hash>
```

## 5. Run the bridge

On the same machine, from this repository (needs `npm ci` for the `ws`
package):

```sh
node scripts/ws-bridge.mjs --to 127.0.0.1:9999 --port 8765 \
  --origin https://<user>.github.io \
  --cert /etc/letsencrypt/live/<host>/fullchain.pem \
  --key /etc/letsencrypt/live/<host>/privkey.pem
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--to HOST:PORT` | `127.0.0.1:9999` | The game server |
| `--port N` | `8765` | Port to listen on |
| `--host ADDR` | `0.0.0.0` | Address to listen on |
| `--path P` | `/socket` | WebSocket path |
| `--origin URL` | required, repeatable | Sites allowed to connect, e.g. `https://<user>.github.io`. For local testing add `http://127.0.0.1:8080`. |
| `--cert FILE`, `--key FILE` | none | Serve `wss://` directly |
| `--max-per-address N` | `8` | Connections allowed from one IP address |

A page served over `https` can only connect to `wss://` addresses, except
`ws://127.0.0.1` and `ws://localhost`. Either give the bridge a certificate,
or run it without one behind a TLS proxy. With Caddy:

```
seer.example.com {
  reverse_proxy /socket 127.0.0.1:8765
}
```

The server address for players is then `wss://seer.example.com/socket`.

The origin is the scheme and host only, without the repository path: a site at
`https://alice.github.io/seer-revival/` has the origin
`https://alice.github.io`.

## 6. Players

1. Open the site, choose 联机模式, enter the server address
   (`wss://<host>:8765/socket`), then 连接服务器.
2. Click 邀请码注册 at the top of the page and register with an email
   address, a password and the invitation code. The registration page uses
   the server address entered in step 1.
3. Back in the game, log in with that email address and password.

## Checked

With the server, the bridge and the page on one machine:

- registration with an invitation code created account 100000000;
- registering again with the same code returned error 5012 (code already
  used);
- login through the bridge succeeded;
- the page in 联机模式 reached the crew rules screen (船员守则) after login.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| The page cannot connect; the bridge logs nothing | The page's origin is not in `--origin`, or the address uses `ws://` from an `https` page. |
| Registration says the code is invalid | The code was used, revoked or expired, or was mistyped. Check it with `invite-entry.js status`. |
| `invite-entry.js` fails with "Check arguments, database permissions and migration 020" | The `--db` path is not absolute, or the server has not been started once to create the database. |
| Login fails right after registering | Type the email address exactly as registered. The server compares it as stored. |
