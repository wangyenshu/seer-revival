// better-sqlite3 for the page, on sql.js (SQLite compiled to WebAssembly).
//
// The kose server opens its database synchronously (new Database(file)), so
// sql.js must be loaded and the saved bytes read from IndexedDB before the
// server's modules run: entry.js calls prepare() first. Every write marks
// the database dirty; it is exported to IndexedDB shortly after, outside a
// transaction, and when the page is hidden.
'use strict';
const { Buffer } = require('buffer');

let SQL = null;
const initial = new Map();
const open = new Set();
let persist = async () => {};

/**
 * Load sql.js and the saved databases before the server starts.
 * opts: { initSqlJs, wasmUrl, load(name) -> Uint8Array|undefined, save(name, bytes) }
 */
async function prepare(opts) {
  SQL = await opts.initSqlJs({ locateFile: () => opts.wasmUrl });
  persist = opts.save;
  for (const name of opts.names || []) {
    const bytes = await opts.load(name);
    if (bytes) initial.set(name, bytes);
  }
}

/** Write every open database now (pagehide, before an export). */
async function flushAll() {
  await Promise.all([...open].map(db => db._flush()));
}

const keyOf = filename => String(filename).split(/[\\/]/).pop();

const toParams = args => {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) && !ArrayBuffer.isView(args[0])) {
    const named = {};
    for (const [k, v] of Object.entries(args[0])) named['@' + k] = named[':' + k] = named['$' + k] = norm(v);
    return named;
  }
  const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return flat.map(norm);
};
const norm = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v instanceof Date ? v.toISOString() : v);
const fixRow = row => {
  for (const k in row) if (row[k] instanceof Uint8Array) row[k] = Buffer.from(row[k]);
  return row;
};

function wrapError(err) {
  const e = new Error(err?.message || String(err));
  const m = /constraint failed|UNIQUE|FOREIGN KEY|NOT NULL|CHECK/i.exec(e.message);
  e.code = m ? 'SQLITE_CONSTRAINT' + (/UNIQUE/i.test(e.message) ? '_UNIQUE' : /FOREIGN/i.test(e.message) ? '_FOREIGNKEY' : /NOT NULL/i.test(e.message) ? '_NOTNULL' : '') : 'SQLITE_ERROR';
  return e;
}

class Statement {
  constructor(db, source) {
    this.database = db;
    this.source = source;
    this.reader = /^\s*(SELECT|PRAGMA|WITH|EXPLAIN|VALUES)\b/i.test(source) || /\bRETURNING\b/i.test(source);
    this._pluck = false;
    this._raw = false;
  }
  pluck(on = true) { this._pluck = on; return this; }
  raw(on = true) { this._raw = on; return this; }
  expand() { return this; }
  safeIntegers() { return this; }
  _rows(args, limit = Infinity) {
    const st = this.database._sql().prepare(this.source);
    try {
      const params = toParams(args);
      if (Array.isArray(params) ? params.length : Object.keys(params).length) st.bind(params);
      const rows = [];
      while (rows.length < limit && st.step()) {
        if (this._pluck) rows.push(st.get()[0]);
        else if (this._raw) rows.push(st.get());
        else rows.push(fixRow(st.getAsObject()));
      }
      return rows;
    } catch (err) {
      throw wrapError(err);
    } finally {
      st.free();
    }
  }
  all(...args) { return this._rows(args); }
  get(...args) { return this._rows(args, 1)[0]; }
  *iterate(...args) { yield* this._rows(args); }
  run(...args) {
    const db = this.database;
    const sql = db._sql();
    const st = sql.prepare(this.source);
    try {
      const params = toParams(args);
      if (Array.isArray(params) ? params.length : Object.keys(params).length) st.bind(params);
      while (st.step()) { /* RETURNING rows are discarded by run(), as in better-sqlite3 */ }
    } catch (err) {
      throw wrapError(err);
    } finally {
      st.free();
    }
    const changes = sql.getRowsModified();
    const rowid = sql.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0;
    db._track(this.source);
    return { changes, lastInsertRowid: rowid };
  }
}

class Database {
  constructor(filename = ':memory:', _options) {
    if (!SQL) throw new Error('better-sqlite3 shim: prepare() was not called');
    this.name = String(filename);
    this.memory = this.name === ':memory:';
    this.key = keyOf(this.name);
    this.open = true;
    this.readonly = false;
    this.inTransaction = false;
    this._pragmas = [];
    this._dirty = false;
    this._timer = 0;
    this._db = new SQL.Database(this.memory ? undefined : initial.get(this.key));
    if (!this.memory) open.add(this);
  }
  _sql() {
    if (!this.open) throw new TypeError('The database connection is not open');
    return this._db;
  }
  _track(source) {
    const s = source.trim().toUpperCase();
    if (/^BEGIN/.test(s)) this.inTransaction = true;
    else if (/^(COMMIT|END|ROLLBACK)(?!\s+TO)/.test(s)) this.inTransaction = false;
    if (!/^(SELECT|PRAGMA\s+\w+\s*$)/.test(s)) this._markDirty();
  }
  _markDirty() {
    if (this.memory) return;
    this._dirty = true;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => void this._flush(), 1500);
  }
  async _flush() {
    if (!this._dirty || !this.open || this.memory) return;
    if (this.inTransaction) { this._markDirty(); return; }
    this._dirty = false;
    // export() closes and reopens sql.js's database, which resets pragmas.
    const bytes = this._db.export();
    for (const p of this._pragmas) this._db.exec('PRAGMA ' + p);
    await persist(this.key, bytes);
  }
  prepare(source) {
    this._sql();
    return new Statement(this, source);
  }
  exec(source) {
    try { this._sql().exec(source); } catch (err) { throw wrapError(err); }
    this._track(source);
    return this;
  }
  pragma(source, opts = {}) {
    // Settings worth keeping across export(); journal_mode means nothing in memory.
    if (/^\s*\w+\s*=/.test(source) && !/journal_mode/i.test(source)) this._pragmas.push(source);
    let res;
    try { res = this._sql().exec('PRAGMA ' + source); } catch (err) { throw wrapError(err); }
    const rows = res[0] ? res[0].values.map(v => Object.fromEntries(res[0].columns.map((c, i) => [c, v[i]]))) : [];
    return opts.simple ? (rows[0] ? Object.values(rows[0])[0] : undefined) : rows;
  }
  transaction(fn) {
    const db = this;
    const wrap = function (...args) {
      if (db.inTransaction) return fn.apply(this, args);
      db.exec('BEGIN');
      try {
        const r = fn.apply(this, args);
        db.exec('COMMIT');
        return r;
      } catch (e) {
        if (db.inTransaction) db.exec('ROLLBACK');
        throw e;
      }
    };
    wrap.deferred = wrap.immediate = wrap.exclusive = wrap;
    return wrap;
  }
  function() { return this; }
  aggregate() { return this; }
  defaultSafeIntegers() { return this; }
  unsafeMode() { return this; }
  serialize() { return Buffer.from(this._sql().export()); }
  async backup() { await this._flush(); }
  close() {
    if (!this.open) return this;
    clearTimeout(this._timer);
    if (this._dirty && !this.memory) {
      const bytes = this._db.export();
      void persist(this.key, bytes);
    }
    this._db.close();
    this.open = false;
    open.delete(this);
    return this;
  }
}

// CommonJS, as the server does `new (require('better-sqlite3'))(file)`.
module.exports = Database;
module.exports.default = Database;
module.exports.prepare = prepare;
module.exports.flushAll = flushAll;
