/**
 * The schedule-time half of the Pinterest board fix: refuse to queue a post
 * whose account has no board at all, before Cloud Tasks retries it three times.
 * See pinterest-no-board.test.ts for the publisher half.
 */

const accountDocs = new Map<string, Record<string, unknown>>();

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ exists: accountDocs.has(id), data: () => accountDocs.get(id) }),
      }),
    }),
  }),
}));

import { NO_PINTEREST_BOARD_MESSAGE } from '@/lib/platforms/pinterest/boards';
import { pinterestBoardBlocker } from '@/lib/posts/pinterest-board-gate';

function mockFetch(pages: Array<{ ok: boolean; status?: number; body: unknown }>) {
  const calls: string[] = [];
  let i = 0;
  global.fetch = jest.fn(async (url: string | URL | Request) => {
    calls.push(String(url));
    const page = pages[Math.min(i++, pages.length - 1)];
    return {
      ok: page.ok,
      status: page.status ?? (page.ok ? 200 : 500),
      json: async () => page.body,
      text: async () => (typeof page.body === 'string' ? page.body : JSON.stringify(page.body)),
    } as Response;
  }) as unknown as typeof fetch;
  return calls;
}

afterEach(() => {
  accountDocs.clear();
  jest.restoreAllMocks();
});

describe('pinterestBoardBlocker (schedule-time gate)', () => {
  it('passes a post with a chosen board without any lookup', async () => {
    const calls = mockFetch([{ ok: true, body: { items: [] } }]);
    expect(await pinterestBoardBlocker('acc1', { acc1: { boardId: 'b1' } })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('refuses when the account has zero boards', async () => {
    accountDocs.set('acc1', { accessToken: 'tok' });
    mockFetch([{ ok: true, body: { items: [] } }]);
    expect(await pinterestBoardBlocker('acc1', undefined)).toBe(NO_PINTEREST_BOARD_MESSAGE);
  });

  it('passes when boards exist, since the publisher falls back to the first', async () => {
    accountDocs.set('acc1', { accessToken: 'tok' });
    mockFetch([{ ok: true, body: { items: [{ id: 'b1', name: 'One' }] } }]);
    expect(await pinterestBoardBlocker('acc1', {})).toBeNull();
  });

  it('lets the post through when Pinterest cannot be asked', async () => {
    // Blocking a schedule on an outage would be worse than the publisher's
    // later, deterministic refusal.
    accountDocs.set('acc1', { accessToken: 'tok' });
    mockFetch([{ ok: false, status: 503, body: 'upstream' }]);
    expect(await pinterestBoardBlocker('acc1', {})).toBeNull();
  });
});
