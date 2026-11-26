import { getAdminDb } from '@/lib/firebase-admin';
import { youtubeForceSslRequestedFor } from '@/lib/socials/youtube-scopes';
import { readYouTubeConfig } from './config';

/**
 * What a new YouTube upload will go out without, said before it goes (#3460).
 *
 * A post's `playlist` and `captions` are applied right after the upload
 * (`applyYouTubeExtras` in `publisher.ts`), and only where the workspace owner
 * is asked for `youtube.force-ssl` (`youtube-scopes.ts`). Everywhere else the publisher skips both and the video goes out
 * without them. Nothing is refused here: the post still publishes, and the
 * draft, edit, schedule and publish answers (MCP, the REST API and the
 * composer) say what will not be applied and where to do it by hand.
 *
 * Server-only: the scope gate reads the access lists.
 */

export type YouTubeExtra = 'playlist' | 'captions';

export interface YouTubeExtrasNotice {
  /** For the model and the API caller: what is skipped, and where to add it. */
  youtubeExtrasNote: string;
  /** The same, for a program to branch on. */
  youtubeExtrasSkipped: YouTubeExtra[];
}

/** The extras this post's YouTube config sets, as the publisher reads them. */
export function youtubeExtrasSet(platformMetadata: unknown, accountId: string | null | undefined): YouTubeExtra[] {
  if (!accountId) return [];
  const config = readYouTubeConfig(platformMetadata, accountId);
  const set: YouTubeExtra[] = [];
  if (typeof config.playlist === 'string' && config.playlist.trim()) set.push('playlist');
  if (Array.isArray(config.captions) && config.captions.length > 0) set.push('captions');
  return set;
}

/** The extras the publisher would skip for this post: none unless it is YouTube and the owner lacks the scope. */
export function youtubeExtrasSkipped(
  platform: string | null | undefined,
  platformMetadata: unknown,
  accountId: string | null | undefined,
  ownerId: string | null | undefined,
): YouTubeExtra[] {
  if ((platform || '').toLowerCase() !== 'youtube') return [];
  const set = youtubeExtrasSet(platformMetadata, accountId);
  if (!set.length || youtubeForceSslRequestedFor(ownerId)) return [];
  return set;
}

/** The sentence the model and the API caller hear. English, like every tool result. */
export function youtubeExtrasNote(skipped: YouTubeExtra[]): string {
  const playlist = skipped.includes('playlist');
  const captions = skipped.includes('captions');
  const what = playlist && captions ? 'its playlist and caption tracks' : playlist ? 'its playlist' : 'its caption tracks';
  const where =
    playlist && captions
      ? 'Details for the playlist, Subtitles for the captions'
      : playlist
        ? 'Details'
        : 'Subtitles';
  return (
    `YouTube will publish this video without ${what}: adding ${playlist && captions ? 'them' : 'it'} from Antwork ` +
    'needs a YouTube permission Antwork does not request for this account. The video itself still goes out. Once it is live, add ' +
    `${playlist && captions ? 'them' : 'it'} in YouTube Studio: Content, the video, then ${where}.`
  );
}

/** The notice for one post, or null when nothing will be skipped. */
export function youtubeExtrasNotice(
  platform: string | null | undefined,
  platformMetadata: unknown,
  accountId: string | null | undefined,
  ownerId: string | null | undefined,
): YouTubeExtrasNotice | null {
  const skipped = youtubeExtrasSkipped(platform, platformMetadata, accountId, ownerId);
  return skipped.length ? { youtubeExtrasNote: youtubeExtrasNote(skipped), youtubeExtrasSkipped: skipped } : null;
}

/**
 * `youtubeExtrasNotice` for the posts of one workspace, reading the owner
 * (whose grant the publisher checks, `account.ownerId`) once, and only when a
 * post sets a playlist or captions. Fails open: an unread workspace says
 * nothing, and the publisher decides again.
 */
export function youtubeExtrasCheck(workspaceId: string) {
  let owner: Promise<string | null> | null = null;
  const ownerOf = async (): Promise<string | null> => {
    try {
      const ws = await getAdminDb().collection('workspaces').doc(workspaceId).get();
      const ownerId = ws.data()?.ownerId;
      return typeof ownerId === 'string' && ownerId ? ownerId : null;
    } catch (error) {
      // error-reporting: log-only — advice before the send; the publisher checks the scope again.
      console.warn('[youtube] extras notice: workspace not read', error instanceof Error ? error.message : error);
      return null;
    }
  };
  return async (
    platform: string | null | undefined,
    platformMetadata: unknown,
    accountId: string | null | undefined,
    /** The account doc's `ownerId`, when the caller already holds it: no workspace read then. */
    knownOwnerId?: string | null,
  ): Promise<YouTubeExtrasNotice | null> => {
    if ((platform || '').toLowerCase() !== 'youtube' || !youtubeExtrasSet(platformMetadata, accountId).length) return null;
    const ownerId = knownOwnerId || (await (owner ??= ownerOf()));
    // No owner read: say nothing rather than guess (an owner who has the scope would be told wrong).
    if (!ownerId) return null;
    return youtubeExtrasNotice(platform, platformMetadata, accountId, ownerId);
  };
}
