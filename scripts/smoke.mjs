#!/usr/bin/env node
// Smoke test of dist/: serves it under a sub-path (as a GitHub project site),
// opens it in Chrome, starts the in-page server, registers and logs in over
// the in-page socket, reloads to check the save survives, then starts the
// client in Ruffle and takes a screenshot.
//   node scripts/smoke.mjs [--chrome /usr/bin/google-chrome] [--shot work/smoke.png]
// Needs the playwright package (npm i -D playwright, or NODE_PATH to a global one).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : d);
const PORT = 8099, BASE = '/seer-revival/';
const MD5_SECRET1 = 'e52d98c459819a11775936d8dfbb7929';
const shot = path.resolve(root, opt('shot', 'work/smoke.png'));
fs.mkdirSync(path.dirname(shot), { recursive: true });

const server = spawn(process.execPath, [path.join(root, 'scripts/serve.mjs'), '--port', String(PORT), '--base', BASE], { stdio: 'inherit' });
await new Promise(r => setTimeout(r, 500));
const browser = await chromium.launch({ executablePath: opt('chrome', process.env.CHROME || undefined), args: ['--autoplay-policy=no-user-gesture-required'] });
const fail = msg => { console.error('FAIL', msg); process.exitCode = 1; };
try {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' || /\[seer\]/.test(m.text())) console.log('[page]', m.type(), m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${PORT}${BASE}`);
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 });
  console.log('ok  service worker controls the page');

  // The in-page server, a registration and a login through the patched WebSocket.
  const t0 = Date.now();
  const result = await page.evaluate(async MD5_SECRET1 => {
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'server.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
    await window.SeerServer.startInPage({ base: new URL('./', location.href).href, proxyUrl: 'ws://in-page.seer.invalid/9999', port: 9999, logLevel: 'warn' });
    const enc = new TextEncoder();
    const talk = (cmd, uid, body) => new Promise((resolve, reject) => {
      const ws = new WebSocket('ws://in-page.seer.invalid/9999');
      ws.binaryType = 'arraybuffer';
      let buf = new Uint8Array(0);
      const timer = setTimeout(() => reject(new Error('timeout cmd ' + cmd)), 10000);
      ws.onopen = () => {
        const p = new Uint8Array(17 + body.length), v = new DataView(p.buffer);
        v.setUint32(0, p.length); p[4] = 49; v.setUint32(5, cmd); v.setUint32(9, uid); p.set(body, 17);
        ws.send(p);
      };
      ws.onmessage = e => {
        const inc = new Uint8Array(e.data), j = new Uint8Array(buf.length + inc.length);
        j.set(buf); j.set(inc, buf.length); buf = j;
        while (buf.length >= 17) {
          const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), len = v.getUint32(0);
          if (buf.length < len) return;
          const got = { cmd: v.getUint32(5), uid: v.getUint32(9), result: v.getInt32(13), body: Array.from(buf.slice(17, len)) };
          buf = buf.slice(len);
          if (got.cmd === cmd) { clearTimeout(timer); ws.close(); resolve(got); return; }
        }
      };
      ws.onerror = () => reject(new Error('socket error'));
    });
    const email = 'smoke@test.local';
    const reg = new Uint8Array(160);
    reg.set(enc.encode('secret1'), 0); reg.set(enc.encode(email), 32);
    const r1 = await talk(2, 0, reg);
    const login = new Uint8Array(108);
    login.set(enc.encode(email), 0);
    login.set(enc.encode(MD5_SECRET1), 64); // the client sends md5(password) as 32 hex characters
    const r2 = await talk(104, 0, login);
    await window.SeerServer.flush();
    return { r1, r2 };
  }, MD5_SECRET1);
  console.log(`ok  in-page server started and answered in ${Date.now() - t0} ms`);
  console.log('    register', { uid: result.r1.uid, result: result.r1.result });
  console.log('    login   ', { uid: result.r2.uid, result: result.r2.result, bodyLen: result.r2.body.length });
  if (result.r1.result !== 0 || result.r1.uid < 100000000) fail('registration');
  if (result.r2.result !== 0 || result.r2.body.length < 20) fail('login (md5 of secret1)');

  // The save survives a reload.
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 });
  const kept = await page.evaluate(async () => {
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'server.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
    await window.SeerServer.startInPage({ base: new URL('./', location.href).href, proxyUrl: 'ws://in-page.seer.invalid/9999', port: 9999 });
    const blob = await window.SeerServer.exportSave();
    return blob ? blob.size : 0;
  });
  console.log(kept > 0 ? `ok  save kept across reload (${kept} bytes)` : 'FAIL save not kept');
  if (!kept) process.exitCode = 1;

  // The client in Ruffle, through the start panel (单机模式). One tab at a time holds the save.
  await page.close();
  const page2 = await ctx.newPage();
  page2.on('pageerror', e => errors.push(String(e)));
  page2.on('console', m => { if (m.type() === 'error') console.log('[page2]', m.text().slice(0, 300)); });
  const missing = [];
  page2.on('response', r => { if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`); });
  await page2.goto(`http://127.0.0.1:${PORT}${BASE}?auto`);
  await page2.waitForSelector('ruffle-player', { timeout: 30000 });
  await page2.waitForTimeout(Number(opt('wait', 25000)));
  await page2.screenshot({ path: shot });
  console.log('ok  screenshot', shot);
  if (missing.length) console.log('    HTTP errors:\n    ' + missing.slice(0, 20).join('\n    '));
  if (errors.length) console.log('    page errors:\n    ' + errors.slice(0, 10).join('\n    '));
} finally {
  await browser.close();
  server.kill();
}
