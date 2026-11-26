import { isPinterestAppAccessRefused } from '@/lib/platforms/common/error-parser';
import { getPinterestApiBaseUrl } from './token';

/**
 * Pinterest boards: the one place that talks to `/v5/boards`.
 *
 * A pin cannot exist outside a board, so every publish needs a `board_id`. The
 * composer asks the user to pick one; anything that never showed a picker (an
 * MCP draft, a post edited elsewhere) relies on `resolvePinterestBoard` below
 * falling back to the account's first board.
 *
 * That fallback used to live inline in the publisher and fetched
 * `https://api.pinterest.com/boards` — no `/v5`. The request could never
 * succeed, the failure was swallowed, and the publisher then threw "no boards
 * found on this account" for accounts that had boards. Sharing one helper with the boards
 * route means the URL the picker proves works is the URL the publisher uses.
 */

export interface PinterestBoard {
  id: string;
  name: string;
  description: string;
}

/** Pinterest's own reason in an error body, when it gave one. */
function pinterestReason(body: string): { code?: number; message: string | null } {
  try {
    const parsed = JSON.parse(body || '{}') as { code?: unknown; message?: unknown };
    return {
      ...(typeof parsed.code === 'number' ? { code: parsed.code } : {}),
      message: typeof parsed.message === 'string' && parsed.message.trim() ? parsed.message.trim() : null,
    };
  } catch {
    // error-reporting: log-only — probes a body that may not be JSON; the
    // status code alone decides then
    return { message: null };
  }
}

/** The Pinterest API refused or failed the boards call. Not "no boards". */
export class PinterestBoardsLookupError extends Error {
  readonly status: number;
  /** 401/403, or Pinterest's own auth codes: the user must reconnect. */
  readonly isAuthFailure: boolean;
  /**
   * Pinterest refused Antwork's app, not the token (`isPinterestAppAccessRefused`):
   * a fresh token gets the same 403, so asking for a reconnect loops (#3229).
   */
  readonly isAppAccessRefused: boolean;
  /** Pinterest's own message, when it sent one. */
  readonly reason: string | null;

  constructor(status: number, body: string) {
    const { code, message: reason } = pinterestReason(body);
    const isAppAccessRefused = (status === 401 || status === 403) && !!reason && isPinterestAppAccessRefused(reason);
    const isAuthFailure = !isAppAccessRefused && (status === 401 || status === 403 || code === 2 || code === 3);
    super(
      isAppAccessRefused
        ? // Carries Pinterest's words so the parser and the publish route read
          // it as an app-access refusal (`isPinterestAppAccessRefused`), not a dead token.
          `Pinterest refused Antwork's app access to this account (${status}): ${reason}`
        : isAuthFailure
          ? // The status in parentheses is what the error parser and the publish
            // route read: without it a dead token looked unrecognised, so it was
            // retried and filed as `publish:pinterest:unclassified` instead of
            // asking for a reconnect.
            `Pinterest authentication failed (${status === 403 ? 403 : 401}). Please reconnect your Pinterest account.`
          : `Failed to fetch Pinterest boards (${status}): ${body.slice(0, 200)}`,
    );
    this.name = 'PinterestBoardsLookupError';
    this.status = status;
    this.isAuthFailure = isAuthFailure;
    this.isAppAccessRefused = isAppAccessRefused;
    this.reason = reason;
  }
}

const TOKEN_REFUSED_TEXT = 'Pinterest did not accept this account’s token. The user needs to reconnect Pinterest.';

/**
 * What the model and API clients are told when the boards lookup fails, in the
 * same words on every surface (`get_post_context`, drafting, the boards routes).
 * `reconnect` only when a reconnect can fix it.
 */
export function pinterestBoardsLookupFailure(error: unknown): { message: string; reconnect: boolean } {
  if (error instanceof PinterestBoardsLookupError && error.isAppAccessRefused) {
    return {
      message:
        `Pinterest refused Antwork's app access to this account's boards ("${error.reason}"). ` +
        'This is on Antwork’s side, not the token: reconnecting will not help, so do not ask the user to. ' +
        'Pinterest publishing from this account fails until it is resolved; the user can post the Pin directly on Pinterest meanwhile.',
      reconnect: false,
    };
  }
  const reconnect = error instanceof PinterestBoardsLookupError ? error.isAuthFailure : true;
  return {
    message: reconnect ? TOKEN_REFUSED_TEXT : 'Pinterest boards could not be loaded right now.',
    reconnect,
  };
}

type RawBoard = { id: string; name?: string; description?: string };

function formatBoard(board: RawBoard): PinterestBoard {
  return { id: board.id, name: board.name || 'Unnamed Board', description: board.description || '' };
}

/**
 * Every board on the account, following Pinterest's bookmark pagination.
 * Throws `PinterestBoardsLookupError` when Pinterest refuses the first page.
 */
export async function listPinterestBoards(accessToken: string | undefined): Promise<PinterestBoard[]> {
  // No token is the same answer Pinterest would give: reconnect.
  if (!accessToken) throw new PinterestBoardsLookupError(401, '');
  const base = `${getPinterestApiBaseUrl()}/v5/boards`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

  const first = await fetch(`${base}?privacy=ALL&page_size=100`, { method: 'GET', headers });
  if (!first.ok) {
    const body = await first.text();
    // Pinterest's body is the only place the real cause lives: a 403 can be an
    // app-access refusal rather than a dead token (#3229).
    console.warn('[pinterest-boards] Pinterest refused the boards lookup:', first.status, body.slice(0, 300));
    throw new PinterestBoardsLookupError(first.status, body);
  }

  const firstData = (await first.json()) as { items?: RawBoard[]; bookmark?: string };
  const boards: RawBoard[] = Array.isArray(firstData.items) ? [...firstData.items] : [];
  let bookmark = firstData.bookmark;

  // A later page failing costs the boards on it, not the whole list: the
  // caller only needs to know whether any board exists and which one is first.
  while (bookmark) {
    const next = await fetch(
      `${base}?privacy=ALL&page_size=100&bookmark=${encodeURIComponent(bookmark)}`,
      { method: 'GET', headers },
    );
    if (!next.ok) break;
    const nextData = (await next.json()) as { items?: RawBoard[]; bookmark?: string };
    const items = Array.isArray(nextData.items) ? nextData.items : [];
    if (items.length === 0) break;
    boards.push(...items);
    bookmark = nextData.bookmark;
  }

  return boards.map(formatBoard);
}

/** How long the connect callback waits on its one boards lookup before connecting as before. */
const CONNECT_PROBE_TIMEOUT_MS = 5_000;

/**
 * The boards lookup once, at connect: does Pinterest refuse Antwork's app
 * access to this account? `refused` only for that (`isAppAccessRefused`);
 * anything else (a dead token, a 5xx, a timeout, a network error) is
 * `unknown`, and the connect goes on as if the lookup never ran (#3434).
 *
 * Pinterest connects such accounts without complaint, and they read as
 * healthy until their first draft or publish is refused; reconnecting gives the
 * same answer.
 */
export async function probePinterestAppAccess(
  accessToken: string,
  timeoutMs = CONNECT_PROBE_TIMEOUT_MS,
): Promise<'ok' | 'refused' | 'unknown'> {
  try {
    const response = await fetch(`${getPinterestApiBaseUrl()}/v5/boards?privacy=ALL&page_size=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return 'ok';
    const body = await response.text();
    console.warn('[pinterest-boards] connect lookup refused:', response.status, body.slice(0, 300));
    return new PinterestBoardsLookupError(response.status, body).isAppAccessRefused ? 'refused' : 'unknown';
  } catch (error) {
    // error-reporting: log-only — a best-effort lookup at connect; the
    // connect goes on without it, and publish still classifies any refusal.
    console.warn('[pinterest-boards] connect lookup failed:', error instanceof Error ? error.message : error);
    return 'unknown';
  }
}

/** Pinterest refused to create a board. `message` is Pinterest's own reason when it gave one. */
export class PinterestBoardCreateError extends Error {
  readonly status: number;
  /** 401/403: the user must reconnect. */
  readonly isAuthFailure: boolean;
  /** Pinterest's message, e.g. a duplicate board name. */
  readonly reason: string | null;

  constructor(status: number, body: string) {
    let reason: string | null = null;
    try {
      const parsed = JSON.parse(body || '{}') as { message?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) reason = parsed.message.trim();
    } catch {
      // error-reporting: log-only — a non-JSON body just means no reason
    }
    super(`Failed to create board: ${body}`);
    this.name = 'PinterestBoardCreateError';
    this.status = status;
    // An app-access refusal is not the token (`isPinterestAppAccessRefused`), so no reconnect.
    this.isAuthFailure = (status === 401 || status === 403) && !(reason && isPinterestAppAccessRefused(reason));
    this.reason = reason;
  }
}

/**
 * Create a board on the account. Shared by the composer's "Create board"
 * dialog (`/api/socials/pinterest/boards/create`) and the agent service's
 * internal route, so a board made over MCP is made the same way.
 * Throws `PinterestBoardCreateError` when Pinterest refuses.
 */
export async function createPinterestBoard(
  accessToken: string,
  input: { name: string; description?: string; privacy?: string },
): Promise<PinterestBoard> {
  const response = await fetch(`${getPinterestApiBaseUrl()}/v5/boards`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: input.name.trim(),
      description: input.description?.trim() || '',
      privacy: input.privacy || 'PUBLIC',
    }),
  });
  if (!response.ok) {
    throw new PinterestBoardCreateError(response.status, await response.text());
  }
  return formatBoard((await response.json()) as RawBoard);
}

/** The board a post chose for this account, if any. */
export function chosenPinterestBoardId(platformMetadata: unknown, accountId: string): string | null {
  if (!platformMetadata || typeof platformMetadata !== 'object') return null;
  const own = (platformMetadata as Record<string, unknown>)[accountId];
  if (!own || typeof own !== 'object') return null;
  const boardId = (own as { boardId?: unknown }).boardId;
  return typeof boardId === 'string' && boardId.trim() ? boardId.trim() : null;
}

/** What the user is told when a Pinterest account has no board to pin to. */
export const NO_PINTEREST_BOARD_MESSAGE =
  'Your Pinterest account has no boards yet, and Pinterest needs one to publish a pin. ' +
  'Open this post in Antwork and use "Create board" in the Pinterest settings next to the composer ' +
  '(or create a board on pinterest.com), then schedule it again.';

export type BoardResolution =
  | { kind: 'chosen'; boardId: string }
  | { kind: 'fallback'; boardId: string; boardName: string }
  | { kind: 'no_boards' };

/**
 * The board this post will publish to: the one chosen in the composer, or the
 * account's first board. `no_boards` is deterministic and user-fixable.
 * Lookup failures propagate as `PinterestBoardsLookupError`.
 */
export async function resolvePinterestBoard(
  accessToken: string | undefined,
  platformMetadata: unknown,
  accountId: string,
): Promise<BoardResolution> {
  const chosen = chosenPinterestBoardId(platformMetadata, accountId);
  if (chosen) return { kind: 'chosen', boardId: chosen };

  const boards = await listPinterestBoards(accessToken);
  if (boards.length === 0) return { kind: 'no_boards' };
  return { kind: 'fallback', boardId: boards[0].id, boardName: boards[0].name };
}
