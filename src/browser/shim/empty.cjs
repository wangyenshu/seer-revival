// Node modules the in-page game server never uses (GM panel, proxy, MySQL,
// mail, console): requiring them works, using them throws.
const unavailable = name => new Proxy(function () {}, {
  get: (_t, k) => (k === '__esModule' ? false : k === 'default' ? unavailable(name) : unavailable(`${name}.${String(k)}`)),
  apply: () => { throw new Error(`${name} is not available in the page`); },
  construct: () => { throw new Error(`${name} is not available in the page`); },
});
module.exports = unavailable('module');
