// AsyncLocalStorage for the page. Browsers have no async context yet, so
// the store set by run() stays current until the work run() started has
// settled. The kose server uses it only to echo a request id in replies of
// the NONO workflow handlers; one player's requests in the page do not
// overlap there, so the reply gets the right id.
export class AsyncLocalStorage {
  constructor() { this.stack = []; }
  getStore() { return this.stack.length ? this.stack[this.stack.length - 1] : undefined; }
  run(store, fn, ...args) {
    const entry = store;
    this.stack.push(entry);
    const done = () => {
      const i = this.stack.lastIndexOf(entry);
      if (i >= 0) this.stack.splice(i, 1);
    };
    let result;
    try { result = fn(...args); } catch (e) { done(); throw e; }
    if (result && typeof result.then === 'function') return result.finally(done);
    done();
    return result;
  }
  enterWith(store) { this.stack.push(store); }
  exit(fn, ...args) { return fn(...args); }
  disable() { this.stack = []; }
}
export default { AsyncLocalStorage };
