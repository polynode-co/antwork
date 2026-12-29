import { ytGet } from '@/lib/platforms/discovery/youtube';
import type { SocialAccount } from '@/types/database';
import { channelConnected, loadChannel } from './approver';
import { toDate } from './store';
import type { YouTubeUpload } from './types';

/** YouTube's ids per call. */
const PER_CALL = 50;

export interface VideoCounts {
  views: number | null;
  likes: number | null;
  comments: number | null;
}

const number = (value: string | undefined) => (value === undefined ? null : Number.parseInt(value, 10) || 0);

/** Counts of published uploads, asked of YouTube when the page shows them and never stored. */
export async function uploadCounts(workspaceId: string, uploads: YouTubeUpload[]): Promise<Record<string, VideoCounts>> {
  const byChannel = new Map<string, Map<string, string>>();
  for (const upload of uploads) {
    const outcome = upload.platformStatus?.youtube;
    if (upload.status !== 'published' || outcome?.status !== 'success' || !outcome.postId) continue;
    const ids = byChannel.get(upload.accountId) ?? new Map<string, string>();
    byChannel.set(upload.accountId, ids.set(outcome.postId, upload.id));
  }
  const counts: Record<string, VideoCounts> = {};
  await Promise.all(
    [...byChannel].map(async ([accountId, ids]) => {
      try {
        const channel = await loadChannel(workspaceId, accountId);
        if (!channel || !channelConnected(channel)) return;
        const account = { ...channel, id: accountId, expiresAt: toDate(channel.expiresAt) ?? undefined } as unknown as SocialAccount;
        const all = [...ids.keys()];
        for (let i = 0; i < all.length; i += PER_CALL) {
          const answer = await ytGet<{ items?: { id: string; statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }[] }>(
            account,
            'videos',
            { part: 'statistics', id: all.slice(i, i + PER_CALL).join(',') },
          );
          for (const item of answer.items ?? []) {
            const uploadId = ids.get(item.id);
            const { viewCount, likeCount, commentCount } = item.statistics ?? {};
            if (uploadId) counts[uploadId] = { views: number(viewCount), likes: number(likeCount), comments: number(commentCount) };
          }
        }
      } catch (error) {
        // error-reporting: log-only — this channel's numbers are left out; the others keep theirs.
        console.warn('[youtube-uploads] no counts for a channel:', error instanceof Error ? error.message : error);
      }
    }),
  );
  return counts;
}
