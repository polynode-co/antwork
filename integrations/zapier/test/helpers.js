'use strict';

const nock = require('nock');
const zapier = require('zapier-platform-core');
const App = require('../index');

const API = 'https://antwork.io';
const PREFIX = '/api/v1';
const KEY = 'ak_testkey_testsecret';

// Zapier's http logging patch wraps `http.request` once per process and keeps
// the first test file's nock-patched function, so later files would bypass
// their own mocks and reach the network. Tests do not need the logging.
const appTester = zapier.createAppTester({ ...App, flags: { ...(App.flags || {}), skipHttpPatch: true } });
const bundle = (inputData = {}, meta = {}) => ({
  authData: { api_key: KEY },
  inputData,
  meta: { zap: { id: 'zap_1' }, ...meta },
});
const api = () =>
  nock(API, { reqheaders: { authorization: `Bearer ${KEY}` } });

beforeAll(() => nock.disableNetConnect());
afterEach(() => {
  const pending = nock.pendingMocks();
  nock.cleanAll();
  if (pending.length) throw new Error(`Unused HTTP mocks: ${pending.join(', ')}`);
});
afterAll(() => nock.enableNetConnect());

module.exports = { App, appTester, bundle, api, PREFIX, KEY };
