/**
 * Account-level audience size: one follower count per connected account per
 * day. See `src/lib/platforms/followers.ts` for the registry and
 * `src/lib/metrics/follower-snapshots.ts` for when it is read.
 *
 * Same honesty model as post metrics (`src/lib/metrics/metric-model.ts`): a
 * count the platform did not give us is never a 0. It is a state and a short
 * reason code, and the page renders a dash with the reason.
 */

export type FollowerUnavailableState =
  /** The platform, or our token's scope, does not expose a follower count. */
  | 'unsupported'
  /** Exposed, but the token lacks the permission the platform asks for. */
  | 'awaiting_permission'
  /** We asked and could not read it today. Says nothing about the real value. */
  | 'unreadable';

export type FollowerState = 'measured' | FollowerUnavailableState;

/** Bounded codes only, never a message or an id: they are tallied in logs. */
export type FollowerReason =
  /** The API has it, but behind a scope we do not request (TikTok, LinkedIn profiles). */
  | 'requires_scope'
  /** The owner hid it (YouTube `hiddenSubscriberCount`). */
  | 'hidden_by_owner'
  /** The platform had not granted the app the permission yet (Threads insights; old snapshots). */
  | 'awaiting_review'
  | 'token_expired'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'platform_error';

export type FollowerReading =
  | {
      state: 'measured';
      followers: number;
      /** The platform rounds it (YouTube, 3 significant figures). */
      approximate?: boolean;
    }
  | { state: FollowerUnavailableState; reason: FollowerReason };

export function measuredFollowers(followers: number, approximate = false): FollowerReading {
  return approximate ? { state: 'measured', followers, approximate: true } : { state: 'measured', followers };
}

export function unavailableFollowers(state: FollowerUnavailableState, reason: FollowerReason): FollowerReading {
  return { state, reason };
}

/** The reading a failed HTTP response stands for. */
export function followersFromStatus(status: number): FollowerReading {
  if (status === 401) return unavailableFollowers('unreadable', 'token_expired');
  if (status === 403) return unavailableFollowers('unreadable', 'forbidden');
  if (status === 404) return unavailableFollowers('unreadable', 'not_found');
  if (status === 429) return unavailableFollowers('unreadable', 'rate_limited');
  return unavailableFollowers('unreadable', 'platform_error');
}

/** A whole, non-negative number, from a number or a numeric string. */
export function asCount(raw: unknown): number | null {
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** Every follower read is one small request; none should hold the cron up. */
export const FOLLOWER_FETCH_TIMEOUT_MS = 15_000;

export type JsonResult = { ok: true; data: unknown } | { ok: false; status: number };

/**
 * One GET, as either the parsed body or the failing status. A network error or
 * timeout still throws; the registry turns that into `unreadable`.
 */
export async function getJson(url: string, headers: Record<string, string> = {}): Promise<JsonResult> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(FOLLOWER_FETCH_TIMEOUT_MS) });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, data: (await res.json()) as unknown };
}

/**
 * A bearer-token GET that refreshes once and retries on a 401, for platforms
 * whose access tokens live hours (X, YouTube, Pinterest).
 */
export async function getJsonWithRefresh(
  url: string,
  token: string,
  refresh: (() => Promise<string>) | null,
  extraHeaders: Record<string, string> = {},
): Promise<JsonResult> {
  const first = await getJson(url, { Authorization: `Bearer ${token}`, ...extraHeaders });
  if (first.ok || first.status !== 401 || !refresh) return first;
  let fresh: string;
  try {
    fresh = await refresh();
  } catch (error) {
    // error-reporting: log-only — the token is dead; the snapshot records
    // `token_expired` and the connection-health cron owns reconnect prompts
    console.warn('[followers] token refresh after 401 failed:', error);
    return first;
  }
  return getJson(url, { Authorization: `Bearer ${fresh}`, ...extraHeaders });
}
