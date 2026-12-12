// Bundled to dist/server.js. Runs the kose_seer_ce game server (its compiled
// deploy/baseline/app/dist, unchanged) inside the page, the way aola-revival
// runs its emulator: Node built-ins are replaced by shims (esbuild aliases in
// scripts/build.mjs), the config folder is mounted in memory, SQLite runs on
// sql.js and is kept in IndexedDB, and Ruffle's proxied socket for
// 127.0.0.1:9999 reaches the server through an in-page WebSocket.
//
// The server's modules are required only after the config and the database
// are ready: many of them read server.json when they load.
'use strict';
const vfs = require('fs');
const sqlite = require('better-sqlite3');
const initSqlJs = require('sql.js/dist/sql-wasm.js');
const { installInPageSockets } = require('./sockets.js');
const { idbGet, idbSet, idbDelete } = require('./idb.js');

const DB_KEY = 'seer.db';
let started = null;

async function loadConfig(base, overrides) {
  const res = await fetch(new URL('server/config.json', base));
  if (!res.ok) throw new Error(`server/config.json: HTTP ${res.status}`);
  const files = await res.json();
  const server = JSON.parse(files['server.json']);
  // 单机模式: one player, no invitations, nothing listens on a real port.
  server.services.game.host = '127.0.0.1';
  server.services.regist.mode = 'invite';
  server.services.email = { enabled: false };
  server.services.gm.enabled = false;
  server.services.proxy.enabled = false;
  server.database = { type: 'sqlite', path: 'data/' + DB_KEY, options: { verbose: false } };
  server.logging.level = overrides.logLevel || server.logging.level;
  Object.assign(server.services.game, overrides.game || {});
  files['server.json'] = JSON.stringify(server);
  vfs.mount('/app/config', files);
  return server;
}

/** 单机模式 has no invitation codes: any 邮箱 registers, and a first login makes the account. */
function openRegistration() {
  const { InvitationRepository } = require('@kose/DataBase/repositories/Player/InvitationRepository');
  const { LoginManager } = require('@kose/GameServer/Game/Login/LoginManager');
  const { AccountRepository } = require('@kose/DataBase');
  InvitationRepository.prototype.Register = function (email, passwordHash) {
    return this.RegisterAllowed(email.trim().toLowerCase(), passwordHash);
  };
  const login = LoginManager.prototype.HandleEmailLogin;
  LoginManager.prototype.HandleEmailLogin = async function (session, email, passwordMD5) {
    try {
      const wire = Buffer.isBuffer(passwordMD5) ? passwordMD5.toString('ascii') : '';
      const name = String(email || '').trim().toLowerCase();
      if (/^[0-9a-fA-F]{32}$/.test(wire) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(name) && !(await new AccountRepository().FindByEmail(name))) {
        await new InvitationRepository().RegisterAllowed(name, wire.toLowerCase());
        console.info('[seer] 单机模式: 新账号', name);
      }
    } catch (err) {
      console.warn('[seer] 自动注册失败', err);
    }
    return login.call(this, session, String(email || '').trim().toLowerCase(), passwordMD5);
  };
}

/** One tab at a time: two in-page servers would overwrite each other's save. */
function holdTabLock() {
  if (!navigator.locks) return Promise.resolve();
  return new Promise((resolve, reject) => {
    navigator.locks.request('seer-revival-inpage', { ifAvailable: true }, lock => {
      if (!lock) {
        reject(new Error('单机模式已在另一个标签页中运行，请先关闭那个标签页'));
        return undefined;
      }
      resolve();
      return new Promise(() => {}); // held until the page goes away
    });
  });
}

async function boot(cfg) {
  await holdTabLock();
  const base = new URL(cfg.base || './', location.href);
  await loadConfig(base, cfg);
  await sqlite.prepare({
    initSqlJs,
    wasmUrl: new URL('sql-wasm.wasm', base).href,
    names: [DB_KEY],
    load: idbGet,
    save: idbSet,
  });

  // From here on, as dist/index.js's ServiceManager starts the game server.
  const { Logger } = require('@kose/shared/utils');
  const { Config } = require('@kose/shared/config');
  Logger.Initialize(Config.Logging.level);
  const { DatabaseManager, MigrationRunner } = require('@kose/DataBase');
  await DatabaseManager.Instance.Initialize();
  await new MigrationRunner().RunAll();
  require('@kose/GameServer/Game/Battle/effects');
  const { ConfigRegistry } = require('@kose/shared/config/ConfigRegistry');
  const { GetGameConfigRegistrations } = require('@kose/shared/config/ConfigDefinitions');
  ConfigRegistry.Instance.RegisterBatch(GetGameConfigRegistrations());
  await ConfigRegistry.Instance.Initialize();
  if (cfg.openRegistration !== false) openRegistration();
  const { GameServer } = require('@kose/GameServer');
  const server = new GameServer();
  await server.Start();

  const flush = () => sqlite.flushAll();
  addEventListener('pagehide', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
  return server;
}

/**
 * Start the server in the page and route matching WebSocket URLs to it.
 * cfg: { base, proxyUrl, port, logLevel, game }
 */
function startInPage(cfg) {
  if (!started) {
    const port = Number(cfg.port || 9999);
    installInPageSockets(url => (url === cfg.proxyUrl || url.startsWith(cfg.proxyUrl + '?') ? port : undefined));
    started = boot(cfg);
  }
  return started;
}

/** The saved game as a file (存档导出). */
async function exportSave() {
  await sqlite.flushAll();
  const bytes = await idbGet(DB_KEY);
  return bytes ? new Blob([bytes], { type: 'application/vnd.sqlite3' }) : null;
}

/** Replace the saved game (存档导入); the page reloads afterwards. */
async function importSave(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.slice(0, 15)) !== 'SQLite format 3') throw new Error('不是存档文件');
  await idbSet(DB_KEY, bytes);
}

async function resetSave() {
  await idbDelete(DB_KEY);
}

/** For the guide (攻略) page: what server.cjs's /api/guide/account answers, from this page's database. */
async function guideAccount(uid) {
  const { DatabaseManager } = require('@kose/DataBase');
  const db = DatabaseManager.Instance;
  const q = async (sql, params) => {
    try { return await db.Query(sql, params); } catch { return []; }
  };
  const player = (await q('SELECT user_id, nick FROM players WHERE user_id = ?', [uid]))[0];
  if (!player) return null;
  const owned = new Set();
  for (const r of await q('SELECT pet_id FROM player_pet_collection WHERE owner_id = ?', [uid])) if (Number(r.pet_id) > 0) owned.add(Number(r.pet_id));
  let bagCount = 0;
  const pets = (await q('SELECT pet_list FROM player_pets WHERE owner_id = ?', [uid]))[0];
  try {
    const list = JSON.parse(pets?.pet_list || '[]');
    bagCount = list.length;
    for (const p of list) if (Number(p?.petId || p?.id) > 0) owned.add(Number(p.petId || p.id));
  } catch {}
  const unhatched = (await q('SELECT result_pet FROM player_soul_beads WHERE owner_id = ? AND result_pet > 0', [uid])).map(r => Number(r.result_pet));
  const rt = (await q('SELECT current_floor, best_floor, buffs FROM player_rogue_tower WHERE owner_id = ?', [uid]))[0];
  let buffs = [];
  try { buffs = JSON.parse(rt?.buffs || '[]'); } catch {}
  const tc = (await q('SELECT crystals FROM player_trait_crystals WHERE owner_id = ?', [uid]))[0];
  const bounty = await q('SELECT bounty_id FROM player_bounty_clears WHERE owner_id = ?', [uid]);
  return {
    uid: Number(player.user_id),
    nick: String(player.nick || ''),
    ownedPetIds: [...owned].sort((a, b) => a - b),
    unhatchedPetIds: [...new Set(unhatched)].sort((a, b) => a - b),
    bagCount,
    rogueTower: { currentFloor: Math.max(1, Number(rt?.current_floor || 1)), bestFloor: Math.max(0, Number(rt?.best_floor || 0)), buffs: Array.isArray(buffs) ? buffs : [] },
    traitCrystals: Number(tc?.crystals || 0),
    bountyClears: bounty.map(r => String(r.bounty_id)),
    syncedAt: new Date().toISOString(),
  };
}

globalThis.SeerServer = { startInPage, exportSave, importSave, resetSave, guideAccount, flush: () => sqlite.flushAll() };
