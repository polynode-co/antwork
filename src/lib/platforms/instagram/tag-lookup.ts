import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount, UserTag } from '@/types/database';
import { isInstagramTokenExpired, refreshInstagramToken } from './token';
import { instagramMediaTags, normalizeInstagramUsername } from './user-tags';
import { instagramGraphHost, usesInstagramGraph } from './graph-host';

/**
 * Help with the people tagged on Instagram media, where the API offers no
 * username search (there is no "type @be… and pick"):
 *
 * - `recentInstagramTags`: the handles this account already tagged, newest
 *   first, from its own posts. The composer suggests them as the user types;
 *   `get_post_context` hands them to the model.
 * - `checkInstagramTag`: an exact handle looked up with Business Discovery,
 *   which answers for Business and Creator accounts only. A personal account,
 *   an age-gated one, a typo and an outage all come back the same way from
 *   Meta, so anything but a hit is `unchecked`, never "not found": tagging a
 *   personal account still works.
 *   https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery
 */

const IG_API_VERSION = 'v23.0';
const CHECK_TTL_MS = 10 * 60 * 1000;
const CHECK_CACHE_MAX = 500;
/** Posts read per status for suggestions: recent enough, cheap in reads. */
const HISTORY_POSTS = 40;

export type InstagramTagCheck =
  | { username: string; status: 'found'; name: string | null; pictureUrl: string | null }
  | { username: string; status: 'unchecked' };

// Per instance, keyed by account and handle: the same handle is checked while
// it is typed, and Business Discovery counts against the account's rate limit.
const checks = new Map<string, { at: number; check: InstagramTagCheck }>();

export function resetInstagramTagChecks(): void {
  checks.clear();
}

/** Look up one handle. Never throws; anything but a hit is `unchecked`. */
export async function checkInstagramTag(account: SocialAccount, raw: string): Promise<InstagramTagCheck> {
  const username = normalizeInstagramUsername(raw) ?? raw.trim().replace(/^@/, '');
  const unchecked: InstagramTagCheck = { username, status: 'unchecked' };
  if (!normalizeInstagramUsername(raw) || !account.accountId) return unchecked;
  // Business Discovery exists only on graph.facebook.com (Facebook Login and
  // Unified Login). graph.instagram.com answers "nonexisting field
  // (business_discovery)" for every handle (checked 2026-11), so an
  // Instagram Login account is not asked: the call can only cost a request.
  if (usesInstagramGraph(account)) return unchecked;

  const key = `${account.id}:${username}`;
  const hit = checks.get(key);
  if (hit && Date.now() - hit.at <= CHECK_TTL_MS) return hit.check;

  let token = account.accessToken;
  if (token && isInstagramTokenExpired(account)) {
    try {
      token = await refreshInstagramToken(account);
    } catch (error) {
      // error-reporting: log-only — the lookup below fails on a dead token and
      // reads as unchecked; publishing reports the token on its own.
      console.warn('[instagram tag check] token refresh failed:', error instanceof Error ? error.message : error);
    }
  }
  if (!token) return unchecked;

  const host = instagramGraphHost(account);
  const fields = `business_discovery.username(${username}){username,name,profile_picture_url}`;
  const url = `${host}/${IG_API_VERSION}/${account.accountId}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`;

  let check: InstagramTagCheck = unchecked;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = (await res.json()) as {
        business_discovery?: { username?: string; name?: string; profile_picture_url?: string };
      };
      const found = data.business_discovery;
      if (found?.username) {
        check = {
          username: found.username,
          status: 'found',
          name: found.name || null,
          pictureUrl: found.profile_picture_url || null,
        };
      }
    }
  } catch (error) {
    // error-reporting: log-only — a third-party lookup that only decorates the
    // tag; the user can still tag the handle.
    console.warn('[instagram tag check] lookup failed:', error instanceof Error ? error.message : error);
    return unchecked;
  }

  if (checks.size >= CHECK_CACHE_MAX) checks.delete(checks.keys().next().value as string);
  checks.set(key, { at: Date.now(), check });
  return check;
}

/** Check several handles at once, in the order given, each at most once. */
export async function checkInstagramTags(account: SocialAccount, tags: readonly UserTag[]): Promise<InstagramTagCheck[]> {
  const usernames = [...new Set(instagramMediaTags([...tags]).map((t) => t.username))];
  return Promise.all(usernames.map((u) => checkInstagramTag(account, u)));
}

/**
 * The handles this account tagged on its media, newest post first, each once.
 * Published and scheduled posts only: a draft's tags were never confirmed.
 */
export async function recentInstagramTags(workspaceId: string, accountId: string, limit = 20): Promise<string[]> {
  const db = getAdminDb();
  const snaps = await Promise.all(
    ['published', 'scheduled'].map((status) =>
      db
        .collection('posts')
        .where('accountId', '==', accountId)
        .where('status', '==', status)
        .where('workspaceId', '==', workspaceId)
        .orderBy('scheduledFor', 'desc')
        .limit(HISTORY_POSTS)
        .select('content.userTags', 'deletedAt', 'scheduledFor')
        .get(),
    ),
  );
  const docs = snaps
    .flatMap((s) => s.docs)
    .map((d) => d.data())
    .filter((d) => !d.deletedAt)
    .sort((a, b) => toMillis(b.scheduledFor) - toMillis(a.scheduledFor));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const data of docs) {
    const tags = (data.content as { userTags?: UserTag[] } | undefined)?.userTags;
    for (const tag of instagramMediaTags(tags)) {
      const username = normalizeInstagramUsername(tag.username);
      if (!username || seen.has(username)) continue;
      seen.add(username);
      out.push(username);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

function toMillis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value) return (value as { toMillis: () => number }).toMillis();
  if (value instanceof Date) return value.getTime();
  return 0;
}
