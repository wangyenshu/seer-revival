#!/usr/bin/env node
// Builds dist/, a static site:
//
//   dist/index.html, boot.js, config.js, sw.js   the page (web/)
//   dist/server.js, sql-wasm.wasm                the kose game server for the page (src/browser/entry.cjs)
//   dist/server/config.json                      kose's app/config, mounted in memory by the server
//   dist/ruffle/                                 Ruffle
//   dist/<game files>                            kose's client overlay over Reseer's gameres/root
//   dist/files.json                              what the site carries (the worker fetches the rest)
//
// Usage: node scripts/build.mjs [--kose DIR] [--client DIR] [--reseer DIR] [--remote URL|--no-remote] [--out DIR]
//   --kose    a kose_seer_ce checkout                (default vendor/kose)
//   --client  a client folder to use instead of kose's deploy/baseline/client/overlay
//             (your own client: Client.swf, login/, dll/, config/, …)
//   --reseer  Reseer's gameres/root to put on the site  (default vendor/reseer/gameres/root, if fetched)
//   --remote  where the worker fetches game files the site does not carry
//             (default: raw.githubusercontent.com at the pinned Reseer commit)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const RESEER_REPO = process.env.RESEER_RAW || 'https://raw.githubusercontent.com/wangyenshu/Reseer';
const RESEER_COMMIT = process.env.RESEER_COMMIT || '674f0f116cbe1c6273316d5ca7507eb20131bba7';
const kose = path.resolve(root, opt('kose', process.env.KOSE_DIR || 'vendor/kose'));
const app = path.join(kose, 'deploy/baseline/app');
const client = path.resolve(root, opt('client', path.join(kose, 'deploy/baseline/client/overlay')));
const reseer = path.resolve(root, opt('reseer', process.env.RESEER_DIR || 'vendor/reseer/gameres/root'));
const remote = args.includes('--no-remote') ? '' : opt('remote', `${RESEER_REPO}/${RESEER_COMMIT}/gameres/root/`);
const out = path.resolve(root, opt('out', 'dist'));
const exclude = new Set((opt('exclude', '') || '').split(',').filter(Boolean));

for (const [what, dir] of [['kose app', path.join(app, 'dist')], ['client', path.join(client, 'Client.swf')]]) {
  if (!fs.existsSync(dir)) {
    console.error(`missing ${what}: ${dir}\nrun: sh scripts/fetch-sources.sh`);
    process.exit(1);
  }
}
const withReseer = fs.existsSync(reseer);
const build_id = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
console.log(`kose     ${kose}\nclient   ${client}\nreseer   ${withReseer ? reseer : '(not on the site)'}\nremote   ${remote || '(none)'}\nout      ${out}`);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// 1. The game server for the page.
// kose's compiled dist requires a few files that are not in the repository
// (Node fails only when such a line runs). Keep that: those requires throw
// when they run, instead of failing the build.
function missingAtRuntime(koseDist) {
  koseDist = fs.realpathSync(koseDist);
  return {
    name: 'missing-at-runtime',
    setup(b) {
      b.onResolve({ filter: /^\.\.?\// }, a => {
        if (!a.importer.startsWith(koseDist)) return;
        const p = path.resolve(a.resolveDir, a.path);
        if (['', '.js', '/index.js'].some(x => fs.existsSync(p + x) && (x || fs.statSync(p).isFile()))) return;
        console.warn(`note: ${path.relative(koseDist, a.importer)} requires missing ${a.path} (throws if used)`);
        return { path: p, namespace: 'missing' };
      });
      b.onLoad({ filter: /.*/, namespace: 'missing' }, a => ({
        contents: `throw Object.assign(new Error("Cannot find module 'dist/${path.relative(koseDist, a.path).replace(/\\/g, '/')}'"), { code: 'MODULE_NOT_FOUND' });`,
        loader: 'js',
      }));
    },
  };
}
const shim = f => path.join(root, 'src/browser/shim', f);
const empty = shim('empty.cjs');
const bundle = await build({
  entryPoints: [path.join(root, 'src/browser/entry.cjs')],
  outfile: path.join(out, 'server.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'error',
  plugins: [missingAtRuntime(path.join(app, 'dist'))],
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' },
  inject: [shim('buffer-global.js')],
  nodePaths: [path.join(root, 'node_modules')],
  alias: {
    '@kose': path.join(app, 'dist'),
    fs: shim('fs.js'), 'node:fs': shim('fs.js'),
    path: 'path-browserify', 'node:path': 'path-browserify',
    crypto: shim('crypto.js'), 'node:crypto': shim('crypto.js'),
    net: shim('net.js'), 'node:net': shim('net.js'),
    'node:async_hooks': shim('async_hooks.js'), async_hooks: shim('async_hooks.js'),
    timers: shim('timers.js'), 'node:timers': shim('timers.js'),
    events: 'events', 'node:events': 'events',
    buffer: 'buffer', 'node:buffer': 'buffer',
    string_decoder: 'string_decoder',
    'better-sqlite3': shim('better-sqlite3.cjs'),
    // Used only by the GM panel, the proxy, MySQL, mail and the console: never by the game server.
    stream: empty, http: empty, https: empty, readline: empty, 'fs/promises': empty, express: empty, cors: empty,
    nodemailer: empty, 'mysql2/promise': empty, mysql2: empty, ws: empty, axios: empty, child_process: empty, os: empty,
    url: empty, zlib: empty, util: empty, tls: empty, dgram: empty, worker_threads: empty,
  },
});
// A CommonJS file bundled as an ES module fails in the browser with "exports is not
// defined". esbuild does that when a package.json above the file says "type": "module".
const esm = bundle.warnings.filter(w => w.id === 'commonjs-variable-in-esm');
if (esm.length) {
  console.error(`error: ${esm.length} CommonJS files were bundled as ES modules, first: ${esm[0].location?.file}\n` +
    'kose\'s deploy/baseline/app/package.json is probably missing: run sh scripts/fetch-sources.sh again,\n' +
    'and check that no package.json between the kose checkout and this folder sets "type": "module".');
  fs.rmSync(path.join(out, 'server.js'), { force: true });
  process.exit(1);
}
fs.copyFileSync(path.join(root, 'node_modules/sql.js/dist/sql-wasm.wasm'), path.join(out, 'sql-wasm.wasm'));

// 2. kose's config folder, as one file.
const config = {};
const walk = (dir, rel = '') => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), r);
    else if (/\.(json|xml)$/.test(e.name)) config[r] = fs.readFileSync(path.join(dir, e.name), 'utf8');
  }
};
walk(path.join(app, 'config'));
fs.mkdirSync(path.join(out, 'server'));
fs.writeFileSync(path.join(out, 'server/config.json'), JSON.stringify(config));

// 3. Ruffle.
const ruffle = path.join(root, 'node_modules/@ruffle-rs/ruffle');
fs.cpSync(ruffle, path.join(out, 'ruffle'), { recursive: true, filter: s => !/\.(map|md)$|package\.json$|LICENSE/.test(path.basename(s)) || s === ruffle });

// 4. Game files: Reseer's root, then the client over it (the client wins, as in kose's server.cjs).
const files = new Set();
const SKIP = new Set(['.git', '.DS_Store', 'Thumbs.db']);
const copyTree = (from, label) => {
  let n = 0;
  const go = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(e.name) || e.name.startsWith('._')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (exclude.has(r.split('/')[0])) continue;
      const src = path.join(dir, e.name), dst = path.join(out, r);
      if (e.isDirectory()) { fs.mkdirSync(dst, { recursive: true }); go(src, r); }
      else if (e.isFile()) {
        fs.rmSync(dst, { force: true });
        try { fs.linkSync(src, dst); } catch { fs.copyFileSync(src, dst); }
        files.add(r);
        n++;
      }
    }
  };
  go(from, '');
  console.log(`${label}: ${n} files`);
};
if (withReseer) copyTree(reseer, 'reseer');
copyTree(client, 'client');

// 5. The page, and its display font (站酷庆科黄油体, OFL): the woff2 slices of
// @fontsource's split, so a browser downloads only those with characters on the page.
for (const f of ['index.html', 'style.css', 'boot.js', 'sw.js']) fs.copyFileSync(path.join(root, 'web', f), path.join(out, f));
const font = path.join(root, 'node_modules/@fontsource/zcool-qingke-huangyou');
fs.mkdirSync(path.join(out, 'fonts/files'), { recursive: true });
for (const f of fs.readdirSync(path.join(font, 'files'))) if (/-400-normal\.woff2$/.test(f)) fs.copyFileSync(path.join(font, 'files', f), path.join(out, 'fonts/files', f));
fs.writeFileSync(path.join(out, 'fonts/display.css'), fs.readFileSync(path.join(font, '400.css'), 'utf8').replace(/, url\([^)]*\.woff\) format\('woff'\)/g, ''));
fs.copyFileSync(path.join(font, 'LICENSE'), path.join(out, 'fonts/LICENSE.txt'));
const userConfig = fs.existsSync(path.join(root, 'web/config.js')) ? fs.readFileSync(path.join(root, 'web/config.js'), 'utf8') : '';
fs.writeFileSync(path.join(out, 'config.js'),
  `// Written by scripts/build.mjs.\nwindow.SEER_CONFIG = ${JSON.stringify({ build: build_id, remote }, null, 1)};\n${userConfig}`);
// register.html (联机模式's invitation page) connects to <origin>/socket: send it to the server chosen on the start page.
const reg = path.join(out, 'register.html');
if (fs.existsSync(reg)) {
  const html = fs.readFileSync(reg, 'utf8');
  const redirect = `<script>(()=>{const R=WebSocket,u=localStorage.getItem('seer-online-url');if(u)window.WebSocket=new Proxy(R,{construct:(t,a)=>Reflect.construct(t,[/\\/socket$/.test(String(a[0]))?u:a[0],...a.slice(1)])})})();</script>`;
  fs.rmSync(reg);
  fs.writeFileSync(reg, html.replace('<script>', redirect + '<script>').replace('href="/"', 'href="./"'));
}
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(out, '404.html'), '<!doctype html><meta charset="utf-8"><title>404</title><p>404</p>');
// Everything on the site, so the worker asks the remote only for what is not here.
const all = [];
const list = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) list(path.join(d, e.name), r); else all.push(r); } };
list(out, '');
all.push('files.json');
fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify(all.sort()));

let bytes = 0;
const size = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) size(p); else bytes += fs.statSync(p).size; } };
size(out);
console.log(`dist: ${files.size} game files, ${(bytes / 2 ** 20).toFixed(0)} MB`);
if (bytes > 1024 * 2 ** 20) console.warn('warning: GitHub Pages sites should stay under 1 GB; build without --reseer to let the worker fetch game files from Reseer instead.');
