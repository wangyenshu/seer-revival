// node:net for the server in the page. createServer() gives a server that
// "listens" on a port number in a registry; connect(port) (used by the
// in-page WebSocket, sockets.js) hands it a socket pair: the server side is
// the Node-style socket the kose GameServer reads, the client side is a
// plain object with send/close callbacks.
import { EventEmitter } from 'events';
import { Buffer } from 'buffer';

const listening = new Map();
let nextPort = 50000;

class InPageSocket extends EventEmitter {
  constructor(peer) {
    super();
    this.peer = peer;
    this.remoteAddress = '127.0.0.1';
    this.remotePort = nextPort++;
    this.remoteFamily = 'IPv4';
    this.destroyed = false;
    this.writable = true;
    this.readable = true;
    this.bytesWritten = 0;
  }
  write(data, enc, cb) {
    if (typeof enc === 'function') { cb = enc; enc = undefined; }
    if (this.destroyed) return false;
    const bytes = typeof data === 'string' ? Buffer.from(data, enc || 'utf8') : Buffer.from(data);
    this.bytesWritten += bytes.length;
    this.peer.send(new Uint8Array(bytes));
    if (cb) queueMicrotask(cb);
    return true;
  }
  end(data, enc, cb) {
    if (data !== undefined && typeof data !== 'function') this.write(data, enc);
    this.destroy();
    if (typeof cb === 'function') queueMicrotask(cb);
    return this;
  }
  destroy(err) {
    if (this.destroyed) return this;
    this.destroyed = true;
    this.writable = false;
    this.readable = false;
    this.peer.close();
    setTimeout(() => {
      if (err) this.emit('error', err);
      this.emit('close', !!err);
    }, 0);
    return this;
  }
  /** Bytes from the client (the game). */
  push(bytes) {
    if (!this.destroyed) this.emit('data', Buffer.from(bytes));
  }
  setNoDelay() { return this; }
  setKeepAlive() { return this; }
  setTimeout() { return this; }
  ref() { return this; }
  unref() { return this; }
  pause() { return this; }
  resume() { return this; }
  address() { return { address: '127.0.0.1', family: 'IPv4', port: 0 }; }
}

class InPageServer extends EventEmitter {
  constructor(onConnection) {
    super();
    this.listening = false;
    this.port = 0;
    if (onConnection) this.on('connection', onConnection);
  }
  listen(port, host, cb) {
    if (typeof host === 'function') { cb = host; host = undefined; }
    if (typeof port === 'object' && port) port = port.port;
    this.port = Number(port) || 0;
    listening.set(this.port, this);
    this.listening = true;
    setTimeout(() => {
      this.emit('listening');
      cb?.();
    }, 0);
    return this;
  }
  close(cb) {
    if (listening.get(this.port) === this) listening.delete(this.port);
    this.listening = false;
    setTimeout(() => {
      this.emit('close');
      cb?.();
    }, 0);
    return this;
  }
  address() { return { address: '127.0.0.1', family: 'IPv4', port: this.port }; }
  ref() { return this; }
  unref() { return this; }
}

export const createServer = (opts, onConnection) =>
  new InPageServer(typeof opts === 'function' ? opts : onConnection);

/**
 * Connect a client to an in-page server. `peer` receives what the server
 * writes (send(Uint8Array)) and is told when the server closes (close()).
 * Returns { send(bytes), close() } for the client, or null if nothing listens.
 */
export function connectInPage(port, peer) {
  const server = listening.get(Number(port));
  if (!server) return null;
  const socket = new InPageSocket(peer);
  server.emit('connection', socket);
  return {
    send: bytes => socket.push(bytes),
    close: () => {
      if (socket.destroyed) return;
      socket.destroyed = true;
      socket.writable = false;
      setTimeout(() => {
        socket.emit('end');
        socket.emit('close', false);
      }, 0);
    },
  };
}

export const isListening = port => listening.has(Number(port));

export class Socket extends EventEmitter {
  connect() { throw new Error('net.Socket.connect is not available in the page'); }
}
export const connect = () => { throw new Error('net.connect is not available in the page'); };
export const createConnection = connect;
export const isIP = s => (/^\d+\.\d+\.\d+\.\d+$/.test(s) ? 4 : s.includes(':') ? 6 : 0);
export const Server = InPageServer;

export default { createServer, connectInPage, isListening, Socket, Server, connect, createConnection, isIP };
