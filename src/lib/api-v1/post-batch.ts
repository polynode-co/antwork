import type { PostReadiness } from './post-result';
import type { InstagramTagCheck } from '@/lib/platforms/instagram/tag-lookup';
import type { YouTubeExtra } from '@/lib/platforms/youtube/extras-notice';

/**
 * The per-target answer of the endpoints that act on several posts at once:
 * `POST /api/v1/posts` (one post per target) and the campaign publish and
 * schedule. A target fails alone, so the body always carries one
 * `post_result` per target, and the status describes the batch.
 */

/** One target's line in the answer, in caller order. */
export interface PostResultRow {
  object: 'post_result';
  id: string | null;
  accountId: string | null;
  platform: string | null;
  status: 'accepted' | 'rejected' | 'failed';
  reason: string | null;
  message: string | null;
  readiness: PostReadiness | null;
  editUrl: string | null;
  settingsUrl: string | null;
  /** Campaign publish: a failed post was requeued (its retry) rather than published fresh. */
  retried?: boolean;
  /** Accepted for approval: the workspace requires it, so the post waits as `pending_approval`. */
  pendingApproval?: boolean;
  /** `POST /posts/schedule`: the time this post was scheduled for (the slot found, with `next_slot`). */
  scheduledFor?: string;
  /** `POST /posts/schedule` with `next_slot`: the posting slot the time came from. */
  slot?: unknown;
  /** `batch_conflict`: the posts of the same call this one would sit too close to. */
  dependsOn?: string[];
  similarRecent?: unknown[];
  /** `tiktok_choices_needed`: what to ask the user for this post. */
  tiktokChoices?: Record<string, unknown>;
  /** `tiktok_choices_needed` after settings were sent: what was wrong with them. */
  problems?: unknown[];
  /** Instagram: each tagged handle looked up on Instagram. */
  tagChecks?: InstagramTagCheck[];
  /** A first comment that will not post: on Free (`upgradeUrl`), or on an account without the comment permission (`reconnectUrl`). */
  firstCommentNote?: string;
  upgradeUrl?: string;
  reconnectUrl?: string;
  /** YouTube: the playlist or caption tracks the upload will go out without, and where to add them (#3460). */
  youtubeExtrasNote?: string;
  youtubeExtrasSkipped?: YouTubeExtra[];
}

export const rejectedRow = (accountId: string | null, platform: string | null, reason: string, message: string): PostResultRow => ({
  object: 'post_result',
  id: null,
  accountId,
  platform,
  status: 'rejected',
  reason,
  message,
  readiness: null,
  editUrl: null,
  settingsUrl: null,
});

/**
 * The batch answer. Nothing accepted is a 400 that still carries the array,
 * because the reason is on each target and a bare error would throw it away.
 * When no account could be bound at all the answer is about the accounts, as
 * it always was; otherwise it is the first bound target's reason.
 */
export function batchAnswer(rows: PostResultRow[], campaignId: string | null, param: string) {
  const body202 = { object: 'post_batch' as const, campaignId, posts: rows };
  if (rows.some(r => r.status === 'accepted')) return { status: 202, body: body202 };
  const unresolvedOnly = rows.every(r => r.status === 'rejected' && r.reason === 'account_unresolved');
  const first = rows.find(r => r.reason !== 'account_unresolved');
  return {
    status: 400,
    body: {
      error: unresolvedOnly
        ? {
            type: 'invalid_request_error',
            code: 'account_unresolved',
            message: 'None of these accounts can be posted to through the API.',
            param,
          }
        : {
            type: 'invalid_request_error',
            code: first?.reason ?? 'no_targets_accepted',
            message: first?.message ?? 'No target account accepted this post.',
            param,
          },
      ...body202,
    },
  };
}

