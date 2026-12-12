// Ruffle has no raw TCP in the browser: its socketProxy option turns the
// game's connection to 127.0.0.1:9999 into `new WebSocket(proxyUrl)`, made
// with the page's global WebSocket when the game connects. In 单机模式 the
// global is replaced (for the in-page URLs only) by this class, which hands
// the bytes to the kose server running in the same page (shim/net.js).
// Every other URL still gets a real WebSocket: 联机模式 is unchanged.
import { connectInPage } from './shim/net.js';

export function installInPageSockets(match) {
  const Real = globalThis.WebSocket;

  class InPageWebSocket extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    CONNECTING = 0;
    OPEN = 1;
    CLOSING = 2;
    CLOSED = 3;

    constructor(url) {
      super();
      this.url = String(url);
      this.protocol = '';
      this.extensions = '';
      this.readyState = 0;
      this.binaryType = 'blob';
      this.bufferedAmount = 0;
      this.onopen = this.onmessage = this.onclose = this.onerror = null;
      const port = match(this.url);
      setTimeout(() => {
        if (this.readyState !== 0) return;
        this.link = connectInPage(port, {
          send: bytes => this._deliver(bytes),
          close: () => this._finish(1000, 'server closed'),
        });
        if (!this.link) {
          this._fire(new Event('error'), this.onerror);
          this._finish(1006, 'in-page server is not running');
          return;
        }
        this.readyState = 1;
        this._fire(new Event('open'), this.onopen);
      }, 0);
    }

    send(data) {
      if (this.readyState !== 1) throw new DOMException('WebSocket is not open', 'InvalidStateError');
      if (typeof data === 'string') this.link.send(new TextEncoder().encode(data));
      else if (data instanceof Blob) void data.arrayBuffer().then(b => this.link?.send(new Uint8Array(b)));
      else if (ArrayBuffer.isView(data)) this.link.send(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice());
      else this.link.send(new Uint8Array(data).slice());
    }

    close(code = 1000, reason = '') {
      if (this.readyState >= 2) return;
      this.readyState = 2;
      setTimeout(() => {
        this.link?.close();
        this._finish(code, reason);
      }, 0);
    }

    _deliver(bytes) {
      if (this.readyState !== 1) return;
      const copy = bytes.slice();
      const data = this.binaryType === 'arraybuffer' ? copy.buffer : new Blob([copy]);
      // Async, as a real socket: the server may answer while the client is still in send().
      setTimeout(() => this._fire(new MessageEvent('message', { data }), this.onmessage), 0);
    }

    _finish(code, reason) {
      if (this.readyState === 3) return;
      this.readyState = 3;
      setTimeout(() => this._fire(new CloseEvent('close', { code, reason, wasClean: code === 1000 }), this.onclose), 0);
    }

    _fire(ev, handler) {
      try { handler?.call(this, ev); } finally { this.dispatchEvent(ev); }
    }
  }

  globalThis.WebSocket = new Proxy(Real, {
    construct(target, args) {
      return match(String(args[0])) !== undefined ? new InPageWebSocket(args[0]) : Reflect.construct(target, args);
    },
  });
  return Real;
}
