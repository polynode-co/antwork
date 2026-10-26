'use strict';

const { App, appTester, bundle, api, PREFIX } = require('./helpers');

describe('workspaces dropdown', () => {
  it('lists workspaces', async () => {
    api()
      .get(`${PREFIX}/workspaces`)
      .reply(200, { object: 'list', workspaces: [{ object: 'workspace', id: 'ws_1', name: 'Acme', brandVersion: 3 }] });
    const rows = await appTester(App.triggers.workspaces.operation.perform, bundle());
    expect(rows).toEqual([{ id: 'ws_1', name: 'Acme' }]);
  });
});

describe('accounts dropdown', () => {
  it('filters by workspace and labels "Platform · name", hiding inactive accounts', async () => {
    api()
      .get(`${PREFIX}/accounts`)
      .query({ workspaceId: 'ws_1' })
      .reply(200, {
        object: 'list',
        accounts: [
          { id: 'a1', workspaceId: 'ws_1', platform: 'linkedin', name: 'Acme', handle: null, active: true, tokenHealth: 'healthy' },
          { id: 'a2', workspaceId: 'ws_1', platform: 'x', name: 'Acme', handle: 'acme', active: true, tokenHealth: 'healthy' },
          { id: 'a3', workspaceId: 'ws_1', platform: 'threads', name: 'Old', handle: null, active: false, tokenHealth: 'expired' },
        ],
      });
    const rows = await appTester(App.triggers.accounts.operation.perform, bundle({ workspace_id: 'ws_1' }));
    expect(rows.map((r) => [r.id, r.label])).toEqual([
      ['a1', 'LinkedIn · Acme'],
      ['a2', 'X (Twitter) · Acme (@acme)'],
    ]);
  });

  it('lists every account without a workspace', async () => {
    api().get(`${PREFIX}/accounts`).reply(200, { object: 'list', accounts: [] });
    expect(await appTester(App.triggers.accounts.operation.perform, bundle())).toEqual([]);
  });
});

describe('New Published Post', () => {
  const posts = [
    { id: 'p1', status: 'published', workspaceId: 'ws_1', accountId: 'a1', createdAt: '2026-10-20T00:00:00Z', publishedAt: '2026-10-20T01:00:00Z' },
    { id: 'p2', status: 'published', workspaceId: 'ws_2', accountId: 'a2', createdAt: '2026-10-19T00:00:00Z', publishedAt: '2026-10-23T01:00:00Z' },
    { id: 'p3', status: 'published', workspaceId: 'ws_1', accountId: 'a3', createdAt: '2026-10-18T00:00:00Z', publishedAt: '2026-10-22T01:00:00Z' },
  ];

  it('asks the API for published posts and returns them newest-published first', async () => {
    api()
      .get(`${PREFIX}/posts`)
      .query({ status: 'published', limit: '100' })
      .reply(200, { object: 'list', posts, nextCursor: null });
    const rows = await appTester(App.triggers.new_published_post.operation.perform, bundle());
    expect(rows.map((r) => r.id)).toEqual(['p2', 'p3', 'p1']);
  });

  it('filters by workspace and account client-side', async () => {
    api()
      .get(`${PREFIX}/posts`)
      .query({ status: 'published', limit: '100' })
      .reply(200, { object: 'list', posts, nextCursor: null });
    const rows = await appTester(
      App.triggers.new_published_post.operation.perform,
      bundle({ workspace_id: 'ws_1', account_id: 'a3' }),
    );
    expect(rows.map((r) => r.id)).toEqual(['p3']);
  });

  it('asks for a small page when loading samples', async () => {
    api()
      .get(`${PREFIX}/posts`)
      .query({ status: 'published', limit: '3' })
      .reply(200, { object: 'list', posts: [], nextCursor: null });
    const rows = await appTester(
      App.triggers.new_published_post.operation.perform,
      bundle({}, { isLoadingSample: true }),
    );
    expect(rows).toEqual([]);
  });
});
