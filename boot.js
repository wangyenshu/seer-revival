// The page: service worker, mode (单机 / 联机), in-page server, Ruffle.
// The Ruffle setup (scaling, IME, wheel) comes from kose_seer_ce's
// deploy/baseline/client/index.html.
'use strict';
(() => {
const cfg = Object.assign({ mode: '', onlineUrl: '', remote: '', build: '', logLevel: 'warn' }, window.SEER_CONFIG || {});
const BASE = new URL('./', location.href);            // the site's folder (…/<repo>/ on GitHub Pages)
const IN_PAGE_URL = 'ws://in-page.seer.invalid/9999'; // never dialled: sockets.js answers it in the page
const GAME_HOST = '127.0.0.1', GAME_PORT = 9999;      // where Client.swf connects (ip.txt, ServerR.xml)

const $ = id => document.getElementById(id);
const stage = $('stage'), frame = $('frame'), screen = $('screen'), game = $('game'), status = $('status'), panel = $('start-panel');
const displayMode = $('display-mode'), fullscreen = $('fullscreen');
const say = text => { status.textContent = text; };
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

// ---- display (kose index.html) ----
if (store.get('seer-display-mode') === 'native') displayMode.value = 'native';
// The window keeps the game's 960×560 shape inside the frame.
function resizeGame() {
  const cs = getComputedStyle(stage), fs = getComputedStyle(frame);
  const w = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(fs.paddingLeft) - parseFloat(fs.paddingRight);
  const h = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(fs.paddingTop) - parseFloat(fs.paddingBottom);
  const scale = Math.max(0.1, Math.min(w / 960, h / 560, displayMode.value === 'native' ? 1 : Infinity));
  screen.style.width = `${Math.floor(960 * scale)}px`;
  screen.style.height = `${Math.floor(560 * scale)}px`;
}
new ResizeObserver(resizeGame).observe(stage);
displayMode.addEventListener('change', () => { resizeGame(); store.set('seer-display-mode', displayMode.value); });
fullscreen.disabled = !document.fullscreenEnabled;
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { say('无法进入全屏，可继续在窗口中游玩'); }
});
document.addEventListener('fullscreenchange', () => {
  fullscreen.textContent = document.fullscreenElement ? '退出全屏' : '全屏';
  resizeGame();
});

// ---- functions Client.swf calls through ExternalInterface (kose index.html) ----
let session = '';
window.getSessionID = () => session;
window.saveSessionID = value => { session = String(value); };
window.clearSessionID = () => { session = ''; };
window.debugFlash = () => {};
const guideModal = $('guide-modal'), guideModalFrame = $('guide-modal-frame');
const closeGuideModal = () => guideModal.classList.remove('open');
$('guide-modal-close').addEventListener('click', closeGuideModal);
addEventListener('keydown', e => { if (e.key === 'Escape' && guideModal.classList.contains('open')) closeGuideModal(); });
window.openSeerGuide = (mapId, uid) => {
  const params = new URLSearchParams();
  if (Number(mapId) > 0) params.set('map', String(Number(mapId)));
  if (Number(uid) > 0) params.set('uid', String(Number(uid)));
  const url = new URL('guide/index.html' + (params.size ? '?' + params : ''), BASE).href;
  $('guide-top-link').href = url;
  $('guide-modal-ext').href = url;
  const win = window.open(url, '_blank');
  if (win) { try { win.opener = null; } catch {} return; }
  guideModalFrame.src = url;
  guideModal.classList.add('open');
};

// ---- service worker: serves absolute paths (/ip.txt, /resource/…) from the site folder,
// and game files the site does not carry from the pinned Reseer commit ----
async function serviceWorker() {
  if (!('serviceWorker' in navigator)) return false;
  const q = new URLSearchParams({ v: cfg.build || '' });
  if (cfg.remote) q.set('remote', cfg.remote);
  try {
    const reg = await navigator.serviceWorker.register(new URL('sw.js?' + q, BASE), { scope: BASE.pathname });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      // First visit, or a forced reload: ask the worker to take this page over.
      const changed = new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
      (reg.active || navigator.serviceWorker.controller)?.postMessage('seer-claim');
      await Promise.race([changed, new Promise(r => setTimeout(r, 3000))]);
    }
    return !!navigator.serviceWorker.controller;
  } catch (err) {
    console.warn('[seer] service worker', err);
    return false;
  }
}
// The guide page asks /api/guide/account; the worker passes it here (单机模式's data lives in this page).
navigator.serviceWorker?.addEventListener('message', async e => {
  if (e.data?.type !== 'seer-guide' || !e.ports[0]) return;
  let body = null;
  try { body = window.SeerServer ? await window.SeerServer.guideAccount(Number(e.data.uid)) : null; } catch {}
  e.ports[0].postMessage(body);
});

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL(src, BASE).href;
    s.onload = resolve;
    s.onerror = () => reject(new Error('无法加载 ' + src));
    document.head.appendChild(s);
  });
}

// ---- mode chooser and saves ----
const onlineUrl = $('online-url');
onlineUrl.value = store.get('seer-online-url') || cfg.onlineUrl || '';
const chosen = () => panel.elements.mode.value;
const showMode = () => {
  $('online-fields').hidden = chosen() !== 'online';
  $('save-reset').hidden = chosen() !== 'inpage';
  $('start').textContent = chosen() === 'online' ? '连接服务器' : '进入游戏';
};
panel.elements.mode.value = store.get('seer-mode') || (cfg.mode === 'online' ? 'online' : 'inpage');
panel.addEventListener('change', showMode);
showMode();

$('save-reset').addEventListener('click', async () => {
  if (!confirm('删除本浏览器中的单机存档（所有账号和精灵）？此操作无法撤销。需要保留的话，先进入游戏，用“存档”菜单导出。')) return;
  await loadScript('server.js');
  await window.SeerServer.resetSave();
  say('单机存档已清除');
});
const saveMenu = $('save-menu');
document.addEventListener('click', e => { if (saveMenu.open && !saveMenu.contains(e.target)) saveMenu.open = false; });
$('save-export').addEventListener('click', async () => {
  saveMenu.open = false;
  const blob = await window.SeerServer.exportSave();
  if (!blob) { say('还没有存档，进入游戏并登录后再导出'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `seer-save-${new Date().toISOString().slice(0, 10)}.db`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  say('存档已导出：' + a.download);
});
$('save-import').addEventListener('click', () => { saveMenu.open = false; $('save-file').click(); });
$('save-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !confirm('用这个文件替换当前的单机存档？页面会重新加载。')) return;
  try {
    await window.SeerServer.importSave(file);
    location.reload();
  } catch (err) { say('导入失败：' + err.message + '。请选择用“导出存档文件”得到的 .db 文件'); }
});

// The console steps aside when the game starts (no animation if reduced motion is asked for).
function leaveConsole() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { panel.hidden = true; return; }
  panel.classList.add('leaving');
  panel.addEventListener('animationend', () => { if (panel.classList.contains('leaving')) panel.hidden = true; }, { once: true });
}

panel.addEventListener('submit', async e => {
  e.preventDefault();
  const mode = chosen();
  let proxyUrl = IN_PAGE_URL;
  if (mode === 'online') {
    proxyUrl = onlineUrl.value.trim();
    if (!/^wss?:\/\/[^/]/.test(proxyUrl)) { say('服务器地址要以 ws:// 或 wss:// 开头'); onlineUrl.focus(); return; }
    if (location.protocol === 'https:' && proxyUrl.startsWith('ws://') && !/^ws:\/\/(127\.0\.0\.1|localhost)[:/]/.test(proxyUrl)) {
      say('https 页面不能连接 ws:// 地址，请改用 wss://'); onlineUrl.focus(); return;
    }
    store.set('seer-online-url', proxyUrl);
  }
  store.set('seer-mode', mode);
  $('start').disabled = true;
  try {
    if (mode === 'inpage') {
      say('正在启动单机服务端，第一次需要几秒钟');
      await loadScript('server.js');
      await window.SeerServer.startInPage({ base: BASE.href, proxyUrl, port: GAME_PORT, logLevel: cfg.logLevel });
      saveMenu.hidden = false;
    } else {
      $('register-link').hidden = false;
    }
    document.body.classList.add('started');
    game.hidden = false;
    resizeGame();
    leaveConsole();
    await startRuffle(proxyUrl);
    say(mode === 'inpage' ? '单机模式：输入任意邮箱和密码登录，第一次登录会创建账号' : '联机模式，服务器 ' + proxyUrl);
  } catch (err) {
    console.error(err);
    say('启动失败：' + (err?.message || err));
    document.body.classList.remove('started');
    panel.hidden = false;
    panel.classList.remove('leaving');
    game.hidden = true;
    resizeGame();
    $('start').disabled = false;
  }
});

// ---- Ruffle (kose index.html) ----
async function startRuffle(proxyUrl) {
  window.RufflePlayer = window.RufflePlayer || {};
  window.RufflePlayer.config = {
    quality: typeof window.orientation === 'undefined' ? 'high' : null,
    publicPath: new URL('ruffle/', BASE).href,
    deviceFontRenderer: 'canvas', scale: 'showAll', forceScale: true, autoplay: 'on', unmuteOverlay: 'hidden',
    allowScriptAccess: true, openUrlMode: 'deny',
    socketProxy: [{ host: GAME_HOST, port: GAME_PORT, proxyUrl }],
  };
  if (!window.RufflePlayer.newest) await loadScript('ruffle/ruffle.js');
  const player = window.RufflePlayer.newest().createPlayer();
  game.appendChild(player);
  // Keep native IME composition intact; Ruffle otherwise submits and clears every candidate update.
  const keyboard = player.shadowRoot.getElementById('virtual-keyboard');
  if (keyboard) {
    let composing = false, compositionCommit;
    const commitText = () => {
      if (composing) return;
      for (const char of keyboard.value) for (const type of ['keydown', 'keyup']) player.dispatchEvent(new KeyboardEvent(type, { key: char, bubbles: true }));
      keyboard.value = '';
    };
    keyboard.addEventListener('compositionstart', () => { clearTimeout(compositionCommit); composing = true; });
    keyboard.addEventListener('compositionend', () => { composing = false; compositionCommit = setTimeout(commitText, 0); });
    keyboard.addEventListener('input', event => {
      event.stopImmediatePropagation();
      if (!composing && !event.isComposing) { clearTimeout(compositionCommit); commitText(); }
    }, true);
    for (const type of ['keydown', 'keyup']) {
      player.addEventListener(type, event => {
        if (event.composedPath()[0] === keyboard && (composing || event.isComposing || event.keyCode === 229)) event.stopImmediatePropagation();
      }, true);
    }
  }
  // Preserve fractional trackpad input lost by Ruffle's integer AS3 wheel delta.
  player.addEventListener('wheel', event => {
    if (event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (typeof player.scrollPetHandbook !== 'function' && typeof player.scrollFusionManual !== 'function') return;
    const rect = player.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.height;
    const pixels = event.deltaY * (event.deltaMode === 0 ? 560 / rect.height : event.deltaMode === 2 ? 352 : 22);
    let handled = typeof player.scrollPetHandbook === 'function' && player.scrollPetHandbook(x, y, pixels);
    if (!handled && typeof player.scrollFusionManual === 'function') {
      const lines = event.deltaY * (event.deltaMode === 0 ? 1 / 100 : event.deltaMode === 2 ? 400 / 22 : 1);
      handled = player.scrollFusionManual(x, y, lines);
    }
    if (handled) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, { capture: true, passive: false });
  await player.ruffle().load({ url: new URL('Client.swf', BASE).href, base: BASE.href });
}

// ---- start ----
(async () => {
  const sw = await serviceWorker();
  if (!sw && location.pathname !== '/') say('浏览器没有启用 Service Worker，游戏文件可能加载不全。请用 https 或 127.0.0.1 打开');
  else say('');
  if (new URLSearchParams(location.search).has('auto')) panel.requestSubmit();
})();
})();
