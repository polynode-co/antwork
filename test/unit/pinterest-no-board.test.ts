/**
 * A Pinterest pin needs a board, and a post that never went through the
 * composer's picker has none chosen.
 *
 * 2026-09-25: a Pinterest post drafted over MCP was scheduled from the Posts
 * list and failed three times a minute later with "no boards found on this
 * account". The publisher's fallback fetched `https://api.pinterest.com/boards`
 * — no `/v5` — so the lookup could never succeed and every board-less post
 * failed, whatever the account held. The failure was retried by Cloud Tasks
 * and filed as `publish:pinterest:unclassified`.
 *
 * Pinned here: the fallback asks the real endpoint, a refused lookup is not
 * mistaken for "no boards", and an account that genuinely has none is a
 * pre-flight refusal (no retry, no `$exception`).
 */

import {
  chosenPinterestBoardId,
  listPinterestBoards,
  NO_PINTEREST_BOARD_MESSAGE,
  PinterestBoardsLookupError,
  resolvePinterestBoard,
} from '@/lib/platforms/pinterest/boards';
import {
  isPreflightRejection,
  parsePlatformError,
  PreflightRejectionError,
  wasRecognised,
} from '@/lib/platforms/common/error-parser';

type FetchCall = { url: string; init?: RequestInit };

function mockFetch(pages: Array<{ ok: boolean; status?: number; body: unknown }>) {
  const calls: FetchCall[] = [];
  let i = 0;
  global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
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
  jest.restoreAllMocks();
});

describe('listPinterestBoards', () => {
  it('asks the v5 endpoint — the missing /v5 was the whole bug', async () => {
    const calls = mockFetch([{ ok: true, body: { items: [{ id: 'b1', name: 'Recipes' }] } }]);
    const boards = await listPinterestBoards('tok');
    expect(calls[0].url).toBe('https://api.pinterest.com/v5/boards?privacy=ALL&page_size=100');
    expect(boards).toEqual([{ id: 'b1', name: 'Recipes', description: '' }]);
  });

  it('follows the bookmark across pages', async () => {
    const calls = mockFetch([
      { ok: true, body: { items: [{ id: 'b1', name: 'One' }], bookmark: 'next' } },
      { ok: true, body: { items: [{ id: 'b2', name: 'Two' }] } },
    ]);
    const boards = await listPinterestBoards('tok');
    expect(boards.map(b => b.id)).toEqual(['b1', 'b2']);
    expect(calls[1].url).toContain('bookmark=next');
  });

  it('throws a lookup error, not an empty list, when Pinterest refuses', async () => {
    mockFetch([{ ok: false, status: 401, body: { code: 2, message: 'auth' } }]);
    await expect(listPinterestBoards('tok')).rejects.toMatchObject({
      name: 'PinterestBoardsLookupError',
      isAuthFailure: true,
    });
  });

  it('treats a missing token as an auth failure without calling Pinterest', async () => {
    const calls = mockFetch([{ ok: true, body: { items: [] } }]);
    await expect(listPinterestBoards(undefined)).rejects.toBeInstanceOf(PinterestBoardsLookupError);
    expect(calls).toHaveLength(0);
  });
});

describe('resolvePinterestBoard', () => {
  it('uses the chosen board without asking Pinterest', async () => {
    const calls = mockFetch([{ ok: true, body: { items: [] } }]);
    const r = await resolvePinterestBoard('tok', { acc1: { boardId: 'chosen' } }, 'acc1');
    expect(r).toEqual({ kind: 'chosen', boardId: 'chosen' });
    expect(calls).toHaveLength(0);
  });

  it('falls back to the first board when none was chosen', async () => {
    mockFetch([{ ok: true, body: { items: [{ id: 'b1', name: 'First' }, { id: 'b2', name: 'Second' }] } }]);
    const r = await resolvePinterestBoard('tok', {}, 'acc1');
    expect(r).toEqual({ kind: 'fallback', boardId: 'b1', boardName: 'First' });
  });

  it('reports no_boards only when the account genuinely has none', async () => {
    mockFetch([{ ok: true, body: { items: [] } }]);
    expect(await resolvePinterestBoard('tok', undefined, 'acc1')).toEqual({ kind: 'no_boards' });
  });

  it('ignores another account’s board and blank ids', () => {
    expect(chosenPinterestBoardId({ other: { boardId: 'x' } }, 'acc1')).toBeNull();
    expect(chosenPinterestBoardId({ acc1: { boardId: '  ' } }, 'acc1')).toBeNull();
  });
});

describe('the no-boards refusal is a pre-flight rejection', () => {
  it('is recognised, so it neither retries nor files an $exception', () => {
    const error = new PreflightRejectionError(NO_PINTEREST_BOARD_MESSAGE);
    expect(isPreflightRejection(error)).toBe(true);
    const parsed = parsePlatformError(error, 'pinterest');
    expect(wasRecognised(parsed)).toBe(true);
    expect(parsed.actionableAdvice).toContain('Create board');
  });
});
