import { getAdminDb } from '@/lib/firebase-admin';
import type { QuotaSurface } from '@/lib/quota-helpers';
import {
  hasValidYouTubeConsent,
  isYouTubePost,
  youtubeApprovalUrl,
  youtubeConsentSummary,
  youtubeConsentWrite,
  type YouTubeConsentGrant,
  type YouTubeConsentWrite,
} from '@/lib/platforms/youtube/consent';
import { ownsYouTubeApproval } from '@/lib/youtube-uploads/approver';
import { youtubePageEnabled } from '@/lib/youtube-uploads/switch';
import { PostingGuardRefusal } from './posting-guards';

/**
 * Per-upload consent for YouTube, at `commitPost`: the one door every schedule
 * and publish goes through, so no surface sends a YouTube post without its
 * owner's yes for that version (`platforms/youtube/consent.ts`).
 *
 * What a send without a valid consent gets depends on who sends it:
 *
 * - the public REST API (`api_*`): refused, `youtube_not_available_via_api`,
 *   consent or not: YouTube is not reachable through the API;
 * - a person in the web app (the composer's Publish or Schedule, the Posts
 *   list's Retry: `web_*`; the YouTube approval page: `approval_app`): that
 *   click is the consent, recorded with source `composer` or `app`. With the
 *   YouTube page on, it has to be the owner's click, or the one of whoever
 *   connected the channel;
 * - a send that carries a consent (`options.consent`: the user's yes in their
 *   AI chat): recorded with source `chat`;
 * - Antwork's own sends (a repeat, a plan restore, the retry of a failure on
 *   our side) and a routine's (`options.onMissing: 'hold'`): held for the
 *   owner's approval, never sent;
 * - anything else (the AI with no yes yet, a Slack button, a client link):
 *   refused, `youtube_consent_needed`, with the summary to show the owner.
 */

type Json = Record<string, unknown>;

export interface YouTubeSendOptions {
  /** The owner's yes, given with this send. */
  consent?: YouTubeConsentGrant;
  /** No consent: hold the post for its owner (a routine) instead of refusing. */
  onMissing?: 'refuse' | 'hold';
}

export type YouTubeGateResult =
  | null
  | { write: YouTubeConsentWrite }
  | { hold: 'routine' | 'recurrence' | 'automatic' };

const PERSON_SOURCES: Partial<Record<QuotaSurface, 'composer' | 'app'>> = {
  web_create: 'composer',
  web_update: 'composer',
  web_retry: 'composer',
  approval_app: 'app',
};

/** Antwork's own sends: no person is there to say yes, so the post waits for one. */
const AUTOMATIC: ReadonlySet<QuotaSurface> = new Set<QuotaSurface>(['recurrence', 'plan_restore', 'internal_retry']);

export async function youtubeSendGate(input: {
  postId?: string;
  workspaceId: string;
  ownerId: string;
  fields: Json;
  surface: QuotaSurface;
  deliverAt: Date;
  publishNow?: boolean;
  actorId?: string;
  options?: YouTubeSendOptions;
}): Promise<YouTubeGateResult> {
  const { postId, workspaceId, fields, surface } = input;
  // The platform is on the fields for a new post; a stored post is read once.
  const fieldsPlatform = typeof fields.platform === 'string' ? fields.platform : undefined;
  if (fieldsPlatform && fieldsPlatform.toLowerCase() !== 'youtube') return null;
  let stored: Json = {};
  if (postId) stored = (await getAdminDb().collection('posts').doc(postId).get()).data() ?? {};
  const post: Json = { ...stored, ...fields };
  if (!isYouTubePost(post)) return null;

  if (surface.startsWith('api')) {
    throw new PostingGuardRefusal({ code: 'youtube_not_available_via_api', platform: 'youtube' });
  }
  if (input.options?.consent) return { write: youtubeConsentWrite(post, input.options.consent) };
  // A version already consented to goes as it is: a new time keeps the yes.
  if (hasValidYouTubeConsent(post)) return null;
  const person = PERSON_SOURCES[surface];
  const actor = input.actorId || (typeof post.updatedBy === 'string' ? post.updatedBy : '') || input.ownerId;
  if (person && youtubePageEnabled() && !(await ownsYouTubeApproval(actor, workspaceId, String(post.accountId ?? '')))) {
    throw new PostingGuardRefusal({ code: 'youtube_approver_only', platform: 'youtube' });
  }
  if (person) return { write: youtubeConsentWrite(post, { source: person, userId: actor }) };

  if (input.options?.onMissing === 'hold') return { hold: 'routine' };
  if (AUTOMATIC.has(surface) && input.options?.onMissing !== 'refuse') {
    return { hold: surface === 'recurrence' ? 'recurrence' : 'automatic' };
  }

  const summary = await youtubeConsentSummary(postId ?? '', post, workspaceId, input.publishNow ? null : input.deliverAt);
  throw new PostingGuardRefusal({
    code: 'youtube_consent_needed',
    platform: 'youtube',
    details: {
      youtubeConsentNeeded: {
        postIds: postId ? [postId] : [],
        posts: [summary],
        approveUrl: postId ? youtubeApprovalUrl(workspaceId, [postId]) : null,
      },
    },
  });
}
