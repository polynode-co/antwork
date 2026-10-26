'use strict';

const { App, appTester, bundle, api, PREFIX } = require('./helpers');

describe('authentication', () => {
  it('sends the key as a Bearer token and tests against /workspaces', async () => {
    api().get(`${PREFIX}/workspaces`).reply(200, { object: 'list', workspaces: [{ id: 'ws_1', name: 'Acme' }] });
    const result = await appTester(App.authentication.test, bundle());
    expect(result.workspaces[0].name).toBe('Acme');
  });

  it('labels the connection by workspace name', () => {
    const label = App.authentication.connectionLabel;
    expect(label({}, { inputData: { workspaces: [{ name: 'Acme' }] } })).toBe('Acme');
    expect(label({}, { inputData: { workspaces: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] } })).toBe('A, B +1 more');
    expect(label({}, { inputData: { workspaces: [] } })).toBe('Antwork');
  });

  it('turns a 401 into an expired-auth error with the reason', async () => {
    api()
      .get(`${PREFIX}/workspaces`)
      .reply(401, { error: { type: 'authentication_error', code: 'api_key_revoked', message: 'This API key was revoked.' } });
    await expect(appTester(App.authentication.test, bundle())).rejects.toMatchObject({
      name: 'ExpiredAuthError',
      message: expect.stringContaining('This API key was revoked.'),
    });
  });

  it('turns a 429 into a ThrottledError honouring Retry-After', async () => {
    api()
      .get(`${PREFIX}/workspaces`)
      .reply(
        429,
        { error: { type: 'rate_limit_error', code: 'rate_limit_burst', message: 'Too many requests.' } },
        { 'Retry-After': '17' },
      );
    const err = await appTester(App.authentication.test, bundle()).catch((e) => e);
    expect(err.name).toBe('ThrottledError');
    expect(JSON.parse(err.message)).toMatchObject({ message: 'Too many requests.', delay: 17 });
  });

  it('explains a missing scope (403)', async () => {
    api()
      .get(`${PREFIX}/workspaces`)
      .reply(403, {
        error: { type: 'permission_error', code: 'insufficient_scope', message: 'This API key does not have the `read` scope.' },
      });
    const err = await appTester(App.authentication.test, bundle()).catch((e) => e);
    const parsed = JSON.parse(err.message);
    expect(parsed.code).toBe('insufficient_scope');
    expect(parsed.status).toBe(403);
    expect(parsed.message).toMatch(/Settings > Developer > Manage API keys/);
  });
});
