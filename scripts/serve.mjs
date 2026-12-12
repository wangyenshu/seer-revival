#!/usr/bin/env node
// Serves dist/ as GitHub Pages would: a plain static host, optionally under a
// sub-path like a project site.
//   node scripts/serve.mjs [--port 8080] [--base /seer-revival/] [--dir dist]
// Then open http://127.0.0.1:8080/ (or …/seer-revival/). The page needs a
// service worker, which browsers allow only on https or localhost/127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : d);
const port = Number(opt('port', 8080));
const base = ('/' + opt('base', '/').replace(/^\/+|\/+$/g, '') + '/').replace('//', '/');
const dir = path.resolve(root, opt('dir', 'dist'));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.xml': 'application/xml', '.swf': 'application/x-shockwave-flash', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.css': 'text/css' };

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (!p.startsWith(base)) { res.writeHead(404).end(); return; }
  let file = path.join(dir, p.slice(base.length));
  if (!file.startsWith(dir)) { res.writeHead(400).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404, { 'Content-Type': 'text/html' }).end('404'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}${base}  (${dir})`));
