import { createHash } from 'node:crypto';
import { FieldPath } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Links Pinterest refused as spam on one account, so the next pin carrying
 * the same link is refused at draft and schedule time instead of failing at
 * publish.
 *
 * Pinterest answers such a pin with 429, code 9, "Sorry! We blocked this link
 * because it may lead to spam." (`isPinterestLinkBlocked`). Sending it again
 * fails the same way, and nothing can check a link beforehand, so the refusal
 * itself is the evidence: prd 2026-11-16, 06:10-06:17, one account sent five
 * pins with a blocked link and each failed at publish, one after another.
 * A site that doesn't allow Pins (400, code 1, `isPinterestSiteNotAllowed`)
 * is held the same way (#3210).
 *
 * Stored on the social account as `{ [linkKey]: ISO time refused }`. The key
 * is a hash of the normalised link: a URL is not a safe Firestore field name
 * and can be long. A link is held for `HOLD_MS` only, because Pinterest can
 * lift a block, and exactly: another page on the same site is not held.
 */

export const BLOCKED_LINKS_FIELD = 'pinterestBlockedLinks';
export const HOLD_MS = 7 * 24 * 60 * 60 * 1000;
export const PINTEREST_LINK_BLOCKED = 'pinterest_link_blocked';

/** The pin's destination link for this account, as the publisher reads it (`platformMetadata[accountId].link`). */
export function pinLink(platformMetadata: unknown, accountId: string | null | undefined): string | null {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return null;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  const link = entry && typeof entry === 'object' ? (entry as { link?: unknown }).link : undefined;
  return typeof link === 'string' && link.trim() ? link.trim() : null;
}

/**
 * The key a link is held under: scheme and host lowercased, the fragment and a
 * trailing slash dropped, so `https://Shop.com/a/` and `https://shop.com/a`
 * are one link. Something that does not parse is keyed as written.
 */
export function blockedLinkKey(link: string): string {
  let normal = link.trim();
  try {
    const url = new URL(normal);
    url.hash = '';
    normal = url.toString();
    if (url.pathname !== '/' && normal.endsWith('/')) normal = normal.slice(0, -1);
    if (url.pathname === '/' && !url.search) normal = normal.replace(/\/$/, '');
  } catch {
    // error-reporting: log-only — not a URL: keyed as written, which still matches the same text
  }
  return createHash('sha256').update(normal).digest('hex').slice(0, 24);
}

/** The link keys still held at `now`, each with the time its hold ends (epoch ms). */
export function heldLinkKeys(recorded: unknown, now = Date.now()): Map<string, number> {
  const out = new Map<string, number>();
  if (!recorded || typeof recorded !== 'object') return out;
  for (const [key, at] of Object.entries(recorded as Record<string, unknown>)) {
    const time = typeof at === 'string' ? Date.parse(at) : NaN;
    if (Number.isFinite(time) && now - time < HOLD_MS) out.set(key, time + HOLD_MS);
  }
  return out;
}

/** `2026-12-09 16:01 UTC`: the same text on web, API and MCP, whatever the server's zone. */
function utcMinute(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * The refusal for a pin whose link Pinterest already blocked on this account,
 * or null. It names when the hold on the link ends (`heldUntil`), so the user
 * knows the same link can be sent again from then. Pure.
 */
export function blockedLinkProblem(
  link: string | null,
  held: ReadonlyMap<string, number>,
  postId?: string | null,
): Record<string, unknown> | null {
  if (!link || !held.size) return null;
  const until = held.get(blockedLinkKey(link));
  if (until === undefined) return null;
  return {
    error: PINTEREST_LINK_BLOCKED,
    message:
      `Pinterest refused ${link.slice(0, 120)} on this account's last pin (as possible spam, or because the site doesn't allow Pins), so this one would fail the same way. ` +
      'This is about the link, not your account or a limit. Change the link or remove it, then send the pin again. ' +
      `Antwork holds this link until ${utcMinute(until)}; from then a pin with it can be tried again.`,
    platform: 'pinterest',
    link,
    heldUntil: new Date(until).toISOString(),
    postId: postId ?? null,
  };
}

/** The account's held link keys with their hold ends. An unreadable doc holds none: the publisher decides again. */
export async function readBlockedLinkKeys(accountId: string): Promise<Map<string, number>> {
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    return heldLinkKeys(snap.data()?.[BLOCKED_LINKS_FIELD]);
  } catch (error) {
    // error-reporting: log-only — an early courtesy check; the publisher refuses the same pin with its own call
    console.warn('[pinterest blocked links] account read failed:', error instanceof Error ? error.message : error);
    return new Map();
  }
}

/** Record a link Pinterest blocked for this account. Best-effort. */
export async function recordBlockedLink(accountId: string, link: string): Promise<void> {
  try {
    await getAdminDb()
      .collection('social_accounts')
      .doc(accountId)
      .update(new FieldPath(BLOCKED_LINKS_FIELD, blockedLinkKey(link)), new Date().toISOString());
  } catch (error) {
    // error-reporting: log-only — a courtesy for the next pin; this pin's failure is recorded by the caller
    console.warn('[pinterest blocked links] could not record a link:', error instanceof Error ? error.message : error);
  }
}
