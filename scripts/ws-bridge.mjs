#!/usr/bin/env node
// 联机模式: a WebSocket → TCP bridge in front of a kose_seer_ce game server,
// for pages served from another origin (GitHub Pages). kose's own
// client/server.cjs does the same for pages it serves itself, and accepts no
// other origin.
//
//   node scripts/ws-bridge.mjs --to 127.0.0.1:9999 --port 8765 \
//        --origin https://<user>.github.io [--origin http://127.0.0.1:8080] \
//        [--cert fullchain.pem --key privkey.pem]
//
// The page's 服务器地址 is then wss://<host>:8765/socket (https pages need
// wss: give --cert/--key, or put the bridge behind a TLS proxy such as Caddy
// or nginx and use its address).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import net from 'node:net';
import { WebSocketServer } from 'ws';

const args = process.argv.slice(2);
const all = n => args.flatMap((a, i) => (a === '--' + n ? [args[i + 1]] : []));
const one = (n, d) => all(n)[0] ?? d;
const [toHost, toPort] = one('to', '127.0.0.1:9999').split(':');
const port = Number(one('port', 8765));
const host = one('host', '0.0.0.0');
const origins = new Set(all('origin'));
const path = one('path', '/socket');
const maxPerAddress = Number(one('max-per-address', 8));
if (!origins.size) {
  console.error('give at least one --origin (the site the page is served from, e.g. https://<user>.github.io)');
  process.exit(1);
}

const tls = one('cert') && one('key') ? { cert: fs.readFileSync(one('cert')), key: fs.readFileSync(one('key')) } : null;
const server = tls ? https.createServer(tls) : http.createServer();
server.on('request', (_req, res) => res.writeHead(426, { 'Content-Type': 'text/plain' }).end('WebSocket only\n'));

const perAddress = new Map();
const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const from = req.socket.remoteAddress || '';
  if (new URL(req.url, 'http://x').pathname !== path || !origins.has(req.headers.origin) || (perAddress.get(from) || 0) >= maxPerAddress) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => {
    perAddress.set(from, (perAddress.get(from) || 0) + 1);
    const tcp = net.connect({ host: toHost, port: Number(toPort) });
    const done = () => {
      const n = (perAddress.get(from) || 1) - 1;
      if (n) perAddress.set(from, n); else perAddress.delete(from);
    };
    tcp.on('data', bytes => { if (ws.readyState === 1) ws.send(bytes); });
    ws.on('message', bytes => tcp.write(bytes));
    ws.on('close', () => { tcp.destroy(); done(); });
    ws.on('error', () => tcp.destroy());
    tcp.on('close', () => ws.close());
    tcp.on('error', () => ws.close(1011));
  });
});
server.listen(port, host, () =>
  console.log(`${tls ? 'wss' : 'ws'}://${host}:${port}${path} → tcp ${toHost}:${toPort}; origins: ${[...origins].join(', ')}`));
