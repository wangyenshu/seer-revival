// Written by scripts/build.mjs.
window.SEER_CONFIG = {
 "build": "20261214133708",
 "remote": ""
};
// Settings of the page. scripts/build.mjs puts these after its own (build id, remote).
Object.assign(window.SEER_CONFIG, {
  // mode: 'inpage',                        // preselect 单机模式 ('inpage') or 联机模式 ('online')
  // onlineUrl: 'wss://example.com/socket', // 联机模式's default server (scripts/ws-bridge.mjs)
  logLevel: 'warn',                         // the in-page server's log level: debug, info, warn, error
});
