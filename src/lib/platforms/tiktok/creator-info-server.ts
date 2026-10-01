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
 * Creator info for a TikTok account already checked to belong to the caller.
 *
 * Shared by the composer's route and the agent's internal route, so the post
 * card in an MCP host offers exactly the options the composer does.
 *
 * TikTok access tokens last 24h while the stored `expiresAt` is the refresh
 * token's year-long expiry (see docs/TIKTOK_EXPIRATION_FIX.md), so the stored
 * date says nothing about whether this token still works. Refresh first when
 * we can; `refreshTikTokToken` mutates the account in place.
 */
export async function loadTikTokCreatorInfo(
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
