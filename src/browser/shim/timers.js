export const setImmediate = (fn, ...args) => setTimeout(fn, 0, ...args);
export const clearImmediate = id => clearTimeout(id);
const g = globalThis;
export const setTimeout_ = g.setTimeout;
export { setTimeout_ as setTimeout };
export const clearTimeout = g.clearTimeout;
export const setInterval = g.setInterval;
export const clearInterval = g.clearInterval;
export default { setImmediate, clearImmediate, setTimeout: g.setTimeout, clearTimeout: g.clearTimeout, setInterval: g.setInterval, clearInterval: g.clearInterval };
