import type { SocialAccount } from '@/types/database';
import { asCount, followersFromStatus, getJson, measuredFollowers, unavailableFollowers, type FollowerReading } from '../common/followers';
import { BLUESKY_PUBLIC_APPVIEW } from './api';

/** `app.bsky.actor.getProfile` → `followersCount`, public, by DID. */
export async function fetchBlueskyFollowers(account: SocialAccount): Promise<FollowerReading> {
  const url = new URL('/xrpc/app.bsky.actor.getProfile', BLUESKY_PUBLIC_APPVIEW);
  url.searchParams.set('actor', account.accountId);
  const res = await getJson(url.toString());
  if (!res.ok) return followersFromStatus(res.status);
  const count = asCount((res.data as { followersCount?: unknown }).followersCount);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}
