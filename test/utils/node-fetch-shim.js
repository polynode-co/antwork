// E2E only (jest.config.js): gaxios loads `node-fetch` with a dynamic
// `import()` outside a browser, which jest's CommonJS loader cannot run
// ("A dynamic import callback was invoked without --experimental-vm-modules").
// Node has fetch built in, so hand it that.
module.exports = { __esModule: true, default: (...args) => globalThis.fetch(...args) };
