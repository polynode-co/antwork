import { getAdminDb } from '@/lib/firebase-admin';
import { readYouTubeConfig, type YouTubePostConfig } from '@/lib/platforms/youtube/config';
import { channelConnected, mayApprove, type ReviewWorkspace } from './approver';
import { storagePathOf } from './freeze';
import { loadSources, type VideoSource } from './sources';
import { readUpload, stateCollection, uploadsCollection, type FileState } from './store';
import type { YouTubeUpload } from './types';
import { uploadView, type UploadView } from './view';

/** What the YouTube page shows, computed on each read: nothing here is stored, so nothing can go stale. */

type Json = Record<string, unknown>;

/** Videos per page of the list; the page asks for more as it scrolls. */
export const PAGE_SIZE = 25;

export interface ReviewVideo extends Omit<VideoSource, 'draftConfig'> {
  /** Settings to start from: the composer's, or a YouTube draft's. "AI-made or altered" is never among them. */
  settings: Partial<Pick<YouTubePostConfig, 'privacyStatus' | 'madeForKids' | 'categoryId' | 'playlist' | 'tags' | 'thumbnailUrl'>>;
  /** The channel the composer or the draft was for. */
  accountId: string | null;
}

export interface ReviewChannel {
  id: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  connected: boolean;
  /** Whether the person looking may approve for it. */
  mayApprove: boolean;
  /** From its last video. */
  defaults: { privacyStatus?: string; madeForKids?: boolean; categoryId?: string };
}

export interface ReviewList {
  videos: ReviewVideo[];
  /** All of them, of which `videos` is the first part. */
  total: number;
  /** Marked "Not for YouTube". */
  hidden: number;
}

/** By suggested time, then the ones without, newest first. */
export function byTime(a: VideoSource, b: VideoSource): number {
  if (a.suggestedAt && b.suggestedAt) return a.suggestedAt.localeCompare(b.suggestedAt) || a.fileId.localeCompare(b.fileId);
  if (a.suggestedAt || b.suggestedAt) return a.suggestedAt ? -1 : 1;
  return (b.addedAt ?? '').localeCompare(a.addedAt ?? '') || a.fileId.localeCompare(b.fileId);
}

function startingSettings(config: YouTubePostConfig): ReviewVideo['settings'] {
  const { privacyStatus, madeForKids, categoryId, playlist, tags, thumbnailUrl } = config;
  return Object.fromEntries(
    Object.entries({ privacyStatus, madeForKids, categoryId, playlist, tags, thumbnailUrl }).filter(([, value]) => value !== undefined),
  );
}

export async function readStates(workspaceId: string): Promise<Map<string, FileState>> {
  const snap = await stateCollection().where('workspaceId', '==', workspaceId).get();
  return new Map(snap.docs.map((doc) => [doc.id, doc.data() as FileState]));
}

/** The videos waiting for an answer, or with `hidden` the ones marked "Not for YouTube". */
export async function reviewList(
  workspaceId: string,
  options: { limit: number; include?: string | null; hidden?: boolean },
): Promise<ReviewList> {
  const [sources, states] = await Promise.all([loadSources(workspaceId), readStates(workspaceId)]);
  // A file outside our storage cannot be copied, so it cannot be approved either.
  const open = sources.filter((s) => !s.onYouTube && !states.get(s.fileId)?.upload && storagePathOf(s.url));
  const waiting = open.filter((s) => !states.get(s.fileId)?.mark);
  const marked = open.filter((s) => states.get(s.fileId)?.mark === 'not_for_youtube');
  const list = (options.hidden ? marked : waiting).sort(byTime);
  const wanted = options.include ? list.findIndex((s) => s.fileId === options.include) + 1 : 0;
  return {
    videos: list.slice(0, Math.max(options.limit, wanted)).map(({ draftConfig, ...source }) => {
      const prefill = states.get(source.fileId)?.prefill as { accountId?: unknown; config?: YouTubePostConfig } | null | undefined;
      return {
        ...source,
        settings: startingSettings(prefill?.config ?? draftConfig ?? {}),
        accountId: typeof prefill?.accountId === 'string' ? prefill.accountId : null,
      };
    }),
    total: list.length,
    hidden: marked.length,
  };
}

export async function reviewChannels(uid: string, workspace: ReviewWorkspace): Promise<ReviewChannel[]> {
  const snap = await getAdminDb().collection('social_accounts').where('workspaceId', '==', workspace.id).where('platform', '==', 'youtube').get();
  const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
  return snap.docs
    .map((doc) => ({ id: doc.id, data: doc.data() as Json }))
    .filter(({ data }) => !data.youtubeDataDeletedAt)
    .map(({ id, data }) => {
      const kept = (data.postDefaults ?? {}) as Json;
      return {
        id,
        name: text(data.accountName) ?? text(data.accountHandle) ?? 'YouTube',
        handle: text(data.accountHandle),
        avatarUrl: text(data.profileImageUrl),
        connected: channelConnected(data),
        mayApprove: mayApprove(uid, workspace, data),
        defaults: {
          ...(text(kept.privacyStatus) ? { privacyStatus: kept.privacyStatus as string } : {}),
          ...(typeof kept.madeForKids === 'boolean' ? { madeForKids: kept.madeForKids } : {}),
          ...(text(kept.categoryId) ? { categoryId: kept.categoryId as string } : {}),
        },
      };
    });
}

export interface UploadLists {
  scheduled: UploadView[];
  attention: UploadView[];
  published: UploadView[];
  publishedTotal: number;
  /** The channel of the newest approval, preselected for the next video. */
  lastChannelId: string | null;
  /** Per channel, the settings of its newest approval: ahead of the ones of its last published video. */
  lastSettings: Record<string, ReviewChannel['defaults']>;
}

/** An upload that waits for a channel nobody can upload to needs the owner now, not at its time. */
function needsChannel(upload: YouTubeUpload, connected: Set<string>): boolean {
  return upload.status === 'scheduled' && !connected.has(upload.accountId);
}

export async function uploadLists(workspaceId: string, channels: ReviewChannel[], publishedLimit: number): Promise<UploadLists> {
  const snap = await uploadsCollection().where('workspaceId', '==', workspaceId).get();
  const uploads = snap.docs.map((doc) => readUpload(doc.id, doc.data()));
  const connected = new Set(channels.filter((c) => c.connected).map((c) => c.id));
  const of = (...statuses: YouTubeUpload['status'][]) => uploads.filter((u) => statuses.includes(u.status));
  const byWhen = (a: YouTubeUpload, b: YouTubeUpload) => a.scheduledFor.getTime() - b.scheduledFor.getTime();
  const published = of('published').sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));
  const lastSettings: UploadLists['lastSettings'] = {};
  const byApproval = [...uploads].sort((a, b) => b.approval.at.getTime() - a.approval.at.getTime());
  for (const upload of byApproval) {
    const { privacyStatus, madeForKids, categoryId } = readYouTubeConfig(upload.platformMetadata, upload.accountId);
    lastSettings[upload.accountId] ??= {
      ...(privacyStatus ? { privacyStatus } : {}),
      ...(typeof madeForKids === 'boolean' ? { madeForKids } : {}),
      ...(categoryId ? { categoryId } : {}),
    };
  }
  return {
    scheduled: [...of('uploading').sort(byWhen), ...of('scheduled').filter((u) => !needsChannel(u, connected)).sort(byWhen)].map(uploadView),
    attention: [
      ...of('failed').sort(byWhen).map(uploadView),
      ...of('scheduled').filter((u) => needsChannel(u, connected)).sort(byWhen).map((u) => ({ ...uploadView(u), problem: 'reconnect' as const })),
    ],
    published: published.slice(0, publishedLimit).map(uploadView),
    publishedTotal: published.length,
    lastChannelId: byApproval[0]?.accountId ?? null,
    lastSettings,
  };
}
