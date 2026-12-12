// The global `process` the kose server and its libraries read in the page.
import { EventEmitter } from 'events';

const started = Date.now();
const proc = new EventEmitter();
Object.assign(proc, {
  title: 'browser',
  browser: true,
  platform: 'browser',
  version: 'v22.0.0',
  versions: {}, // no 'node' here: sql.js (Emscripten) would take the page for Node
  env: { NODE_ENV: 'production' },
  argv: ['node', 'seer'],
  execArgv: [],
  pid: 1,
  arch: 'wasm',
  execPath: '/app/node',
  exitCode: undefined,
  cwd: () => '/app',
  chdir: () => {},
  umask: () => 0o22,
  uptime: () => (Date.now() - started) / 1000,
  hrtime: Object.assign(
    prev => {
      const t = performance.now();
      const s = Math.floor(t / 1000), ns = Math.floor((t % 1000) * 1e6);
      if (!prev) return [s, ns];
      let ds = s - prev[0], dn = ns - prev[1];
      if (dn < 0) { ds--; dn += 1e9; }
      return [ds, dn];
    },
    { bigint: () => BigInt(Math.floor(performance.now() * 1e6)) },
  ),
  memoryUsage: () => ({ rss: 0, heapTotal: 0, heapUsed: performance.memory?.usedJSHeapSize || 0, external: 0, arrayBuffers: 0 }),
  nextTick: (fn, ...args) => queueMicrotask(() => fn(...args)),
  exit: code => { proc.exitCode = code; console.warn('[seer] server asked to exit', code); },
  stdout: { isTTY: false, write: s => (console.log(String(s).replace(/\n$/, '')), true) },
  stderr: { isTTY: false, write: s => (console.error(String(s).replace(/\n$/, '')), true) },
  stdin: { isTTY: false, on() {}, pause() {}, resume() {}, unref() {}, setRawMode() {} },
  emitWarning: w => console.warn(w),
});
export const process = proc;
export default proc;
