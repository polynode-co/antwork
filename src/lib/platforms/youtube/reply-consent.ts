import { createHash } from 'crypto';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { YOUTUBE_CONSENTS } from './consent';

/**
 * Per-reply consent for YouTube comments (`comments/service.ts`): a reply
 * goes out on YouTube only once the channel owner said yes to that reply.
 * From the AI, the first call answers `youtube_consent_needed` with the reply
 * and the comment it answers; the user's yes comes back as
 * `youtube_consent: {userConsented: true}`. In the web app the Reply click is
 * the yes. Each one is kept in `youtube_consents` (`kind: 'reply'`).
 */

export const YOUTUBE_REPLY_CONSENT_MESSAGE =
  'Replying on YouTube needs the channel owner\'s yes for each reply. Show the user the reply text and the comment it answers ' +
  '(`youtubeReplyConsentNeeded`, with the comment as read from the post) and ask whether to post it. ' +
  'Once the user says yes in this conversation, reply_to_comment takes that yes as youtube_consent={"userConsented": true}. ' +
  'A yes is never inferred or given for the user.';

export interface YouTubeReplyConsent {
  postId: string | null;
  platformPostId: string;
  commentId: string | null;
  replyText: string;
  workspaceId: string;
  userId: string;
  source: 'chat' | 'app';
  client: string | null;
}

/** The version a reply consent is for: the comment answered and the exact text. */
export function youtubeReplyVersion(platformPostId: string, commentId: string | null, text: string): string {
  return createHash('sha256').update(JSON.stringify([platformPostId, commentId ?? '', text])).digest('hex').slice(0, 32);
}

export async function recordYouTubeReplyConsent(consent: YouTubeReplyConsent, replyId?: string | null): Promise<void> {
  try {
    await getAdminDb()
      .collection(YOUTUBE_CONSENTS)
      .doc()
      .set({
        kind: 'reply',
        postId: consent.postId,
        platformPostId: consent.platformPostId,
        commentId: consent.commentId,
        replyId: replyId ?? null,
        workspaceId: consent.workspaceId,
        versionHash: youtubeReplyVersion(consent.platformPostId, consent.commentId, consent.replyText),
        userId: consent.userId,
        source: consent.source,
        client: consent.client,
        at: new Date(),
      });
  } catch (error) {
    // error-reporting: log-only — the reply is already out with the user's yes;
    // a record that did not write is a log line, not a failed reply.
    console.error('[youtube-consent] reply record not written', { workspaceId: consent.workspaceId, error });
  }
  await captureServer(consent.userId, EVENTS.YOUTUBE_CONSENT_GIVEN, {
    workspace_id: consent.workspaceId,
    kind: 'reply',
    source: consent.source,
    client: consent.client,
    posts_count: 1,
  });
}
