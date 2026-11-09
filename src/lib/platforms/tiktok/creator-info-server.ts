import { getAdminDb } from '@/lib/firebase-admin';
import { refreshTikTokToken } from '@/lib/platforms/tiktok/token';
import { fetchTikTokCreatorInfo, type TikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info';
import type { SocialAccount } from '@/types/database';

function toAccount(id: string, data: FirebaseFirestore.DocumentData | undefined): SocialAccount {
  return {
    id,
    ...data,
    connectedAt: data?.connectedAt?.toDate?.(),
    lastSyncAt: data?.lastSyncAt?.toDate?.(),
    expiresAt: data?.expiresAt?.toDate?.(),
  } as SocialAccount;
}

/**
 * Creator info per account for a few minutes, shared by every caller on this
 * instance. A batch of TikTok sends (`schedule_post(post_ids=[...])`, "3 reels
 * a day") asked TikTok once per post, each after its own token refresh, and
 * TikTok answered the later ones with a rate limit, read as
 * `tiktok_creator_unavailable` (prd 2026-11). The promise is kept, so posts
 * checked at once share one request; a failure is never kept. The publisher
 * asks TikTok again right before the upload, so a cached answer never decides
 * what is posted.
 */
const CREATOR_TTL_MS = 5 * 60 * 1000;
const creatorCache = new Map<string, { at: number; info: Promise<TikTokCreatorInfo> }>();

/** Test hook: forget cached creator info. */
export function clearTikTokCreatorInfoCache(): void {
  creatorCache.clear();
}

/**
 * Creator info for a TikTok account already checked to belong to the caller.
 *
 * Called by the composer's route (`/api/socials/tiktok/creator-info`, with
 * `fresh`: the owner is looking at it), the send's settings check and the
 * draft's readiness (cached, above).
 *
 * TikTok access tokens last 24h while the stored `expiresAt` is the refresh
 * token's year-long expiry (see docs/TIKTOK_EXPIRATION_FIX.md), so the stored
 * date says nothing about whether this token still works. Refresh first when
 * we can; `refreshTikTokToken` mutates the account in place.
 */
export async function loadTikTokCreatorInfo(
  accountId: string,
  data: FirebaseFirestore.DocumentData | undefined,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<TikTokCreatorInfo> {
  const hit = creatorCache.get(accountId);
  if (!fresh && hit && Date.now() - hit.at < CREATOR_TTL_MS) return hit.info;
  const info = fetchCreatorInfo(accountId, data);
  const entry = { at: Date.now(), info };
  creatorCache.set(accountId, entry);
  info.catch(() => {
    // error-reporting: log-only — only forgets the failed answer; the caller
    // awaits the same promise and answers for the failure itself.
    if (creatorCache.get(accountId) === entry) creatorCache.delete(accountId);
  });
  return info;
}

async function fetchCreatorInfo(
  accountId: string,
  data: FirebaseFirestore.DocumentData | undefined,
): Promise<TikTokCreatorInfo> {
  const adminDb = getAdminDb();
  let account = toAccount(accountId, data);
  if (account.refreshToken) {
    try {
      await refreshTikTokToken(account);
      const updated = await adminDb.collection('social_accounts').doc(accountId).get();
      account = toAccount(updated.id, updated.data());
    } catch (refreshError) {
      // error-reporting: log-only — proceed with the stored token. It may
      // still be inside its 24h window, and the creator_info call reports the
      // real answer either way.
      console.warn(
        'Could not refresh the TikTok token before creator_info:',
        refreshError instanceof Error ? refreshError.message : refreshError,
      );
    }
  }
  return fetchTikTokCreatorInfo(account);
}
