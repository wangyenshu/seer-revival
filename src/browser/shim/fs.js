// In-memory file system for the server in the page.
//
// The kose server reads its configuration from <cwd>/config with
// existsSync/readFileSync and makes the folder of its SQLite file with
// mkdirSync. The page mounts the config bundle here before the server's
// modules load (entry.js); nothing is written to disk.
import path from 'path';
import { Buffer } from 'buffer';

const files = new Map();
const dirs = new Set(['/']);

const abs = p => path.resolve(globalThis.process?.cwd?.() || '/', String(p));

function addDirs(p) {
  for (let d = path.dirname(p); !dirs.has(d); d = path.dirname(d)) dirs.add(d);
}

/** Put files under root: { 'data/json/x.json': '...', ... } */
export function mount(root, entries) {
  for (const [rel, content] of Object.entries(entries)) {
    const p = abs(path.join(root, rel));
    files.set(p, content);
    addDirs(p);
  }
}

function enoent(p, op) {
  const e = new Error(`ENOENT: no such file or directory, ${op} '${p}'`);
  e.code = 'ENOENT';
  return e;
}

export function existsSync(p) {
  const a = abs(p);
  return files.has(a) || dirs.has(a);
}

export function readFileSync(p, opts) {
  const a = abs(p);
  if (!files.has(a)) throw enoent(a, 'open');
  const enc = typeof opts === 'string' ? opts : opts?.encoding;
  const v = files.get(a);
  if (enc) return typeof v === 'string' ? v : Buffer.from(v).toString(enc);
  return typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(v);
}

export function writeFileSync(p, data) {
  const a = abs(p);
  files.set(a, typeof data === 'string' ? data : Buffer.from(data));
  addDirs(a);
}

export function appendFileSync(p, data) {
  const a = abs(p);
  const old = files.has(a) ? readFileSync(a, 'utf8') : '';
  writeFileSync(a, old + String(data));
}

export function mkdirSync(p) {
  const a = abs(p);
  dirs.add(a);
  addDirs(a);
}

export function readdirSync(p) {
  const a = abs(p);
  if (!dirs.has(a)) throw enoent(a, 'scandir');
  const out = new Set();
  const prefix = a === '/' ? '/' : a + '/';
  for (const k of [...files.keys(), ...dirs]) {
    if (k.startsWith(prefix) && k !== a) out.add(k.slice(prefix.length).split('/')[0]);
  }
  return [...out].sort();
}

export function statSync(p) {
  const a = abs(p);
  const isFile = files.has(a);
  if (!isFile && !dirs.has(a)) throw enoent(a, 'stat');
  const size = isFile ? readFileSync(a).length : 0;
  return { size, isFile: () => isFile, isDirectory: () => !isFile, mtimeMs: 0, mtime: new Date(0) };
}

export function unlinkSync(p) {
  files.delete(abs(p));
}

export const promises = {
  readFile: async (p, o) => readFileSync(p, o),
  writeFile: async (p, d) => writeFileSync(p, d),
  mkdir: async p => mkdirSync(p),
  access: async p => { if (!existsSync(p)) throw enoent(abs(p), 'access'); },
};

export default { mount, existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync, promises };
