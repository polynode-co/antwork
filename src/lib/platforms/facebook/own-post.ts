import { getAdminDb } from '@/lib/firebase-admin';
import { publishTypeFor } from '@/lib/platforms/common/media-specs';
import { PlatformReadError } from '@/lib/platforms/common/platform-read-error';
import type { SocialAccount } from '@/types/database';
import { facebookRevokedTokenReason, markFacebookTokenRevoked } from './token-revoked';

/**
 * Whether a Facebook id is one of a Page's own posts, for the comments on it
 * (`findOwnPlatformPost`).
 *
 * One post has several ids. The Page's feed gives `<pageId>_<postId>`, while a
 * Reel or video is published under its video id, the one in its
 * `facebook.com/reel/<id>` link. Meta's page-post reference says the feed
 * "does not return Reels", so a Reel is looked for in what Antwork published
 * and in the Page's own Reels too.
 */

export interface FacebookPostRef {
  /** The Page in `<pageId>_<id>`, alone or ending a link (`constructPlatformUrl` builds those); null when only `<id>` is given. */
  pageId: string | null;
  id: string;
}

/** The post, Reel or video id in an id or a facebook.com link, or null when it holds none. */
export function facebookPostRef(value: unknown): FacebookPostRef | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const plain = /^(?:(\d+)_)?(\d+)$/.exec(text);
  if (plain) return { pageId: plain[1] ?? null, id: plain[2] };
  if (!/^https?:\/\//i.test(text) || !URL.canParse(text)) return null;
  const url = new URL(text);
  if (!/(^|\.)facebook\.com$/i.test(url.hostname)) return null;
  const inPath = /\/(?:reel|videos|posts)\/(?:[^/]+\/)?(?:(\d+)_)?(\d+)\/?$/i.exec(url.pathname);
  if (inPath) return { pageId: inPath[1] ?? null, id: inPath[2] };
  const inQuery = /^\/watch\/?$/i.test(url.pathname) ? url.searchParams.get('v') : null;
  return inQuery && /^\d+$/.test(inQuery) ? { pageId: null, id: inQuery } : null;
}

/** Whether a row of the Page's feed is the post `ref` names, by either of its ids. */
export function isFacebookRow(ref: FacebookPostRef, row: { id: string; permalink?: unknown }): boolean {
  const own = facebookPostRef(row.id);
  if (ref.pageId && ref.pageId !== own?.pageId) return false;
  return ref.id === own?.id || ref.id === facebookPostRef(row.permalink)?.id;
}

/**
 * The id Antwork published `ref` under from this account, or null. A story is
 * left out: Facebook shares no comments on one.
 */
export async function findPublishedFacebookPost(account: SocialAccount, ref: FacebookPostRef): Promise<string | null> {
  if (ref.pageId && ref.pageId !== account.accountId) return null;
  const snap = await getAdminDb()
    .collection('posts')
    .where('platformStatus.facebook.postId', 'in', [ref.id, `${account.accountId}_${ref.id}`])
    .limit(10)
    .get();
  for (const doc of snap.docs) {
    const post = doc.data();
    const status = post.platformStatus?.facebook;
    if (post.accountId !== account.id || post.workspaceId !== account.workspaceId || status?.status !== 'success') continue;
    if (publishTypeFor(post.platformMetadata, account.id) === 'story') continue;
    return status.postId;
  }
  return null;
}

/** Reels read when looking for one: as many as the feed's newest posts. */
const REELS_LOOKED_THROUGH = 25;

/**
 * The Reel `ref` names when the Page's own Reels list it
 * (`GET /{page-id}/video_reels`), else null. The edge lists only the Page's
 * Reels, so another Page's is never found. Facebook failing to answer throws a
 * `PlatformReadError`: that is not "not this Page's Reel".
 */
export async function findOwnFacebookReel(account: SocialAccount, ref: FacebookPostRef): Promise<string | null> {
  if (!account.accessToken || (ref.pageId && ref.pageId !== account.accountId)) return null;
  const params = new URLSearchParams({
    fields: 'id',
    limit: String(REELS_LOOKED_THROUGH),
    access_token: account.accessToken,
  });
  const res = await fetch(`https://graph.facebook.com/v21.0/${account.accountId}/video_reels?${params}`);
  if (!res.ok) {
    const body = await res.text();
    const revoked = facebookRevokedTokenReason(body);
    if (revoked) {
      await markFacebookTokenRevoked(account, revoked);
      throw new PlatformReadError('facebook', 401, 'the Page token is revoked');
    }
    if (res.status === 429 || res.status >= 500) throw new PlatformReadError('facebook', res.status, 'the Page Reels were not returned');
    // error-reporting: log-only — a Page whose Reels Facebook will not list keeps the feed's answer.
    console.warn(`[Facebook] Reels of account ${account.id} not listed (${res.status}):`, body);
    return null;
  }
  const { data } = (await res.json()) as { data?: Array<{ id?: string }> };
  return data?.some((reel) => reel.id === ref.id) ? ref.id : null;
}
