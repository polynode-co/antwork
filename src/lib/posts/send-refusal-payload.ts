import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { NextResponse } from 'next/server';
import { PostQuotaExceededError, quotaRefusalPayload } from './commit-post';
import { dailyCapRefusalPayload, isDailyCapRefusal } from './daily-cap';
import { PINTEREST_BOARD_REQUIRED } from './pinterest-board-gate';
import { postingGuardRefusalPayload } from './posting-guards';
import type { SendRefusalKind } from './publish-post';
import { withAspectFit } from './aspect-fit-hint';
import { publishedPostRefusal } from './published-edit-guidance';
import { youtubeApprovalUrl } from '@/lib/platforms/youtube/approval-url';

/**
 * The words the agent relays for a send held for approval (Agency): a
 * success, not a refusal, because nothing about the post is wrong. The model
 * must not call it scheduled or published, and must not try another way round.
 */
export const PENDING_APPROVAL_MESSAGE =
  'Sent for approval: this workspace requires a person to approve each post before it goes out. ' +
  'It is pending approval, not scheduled or published yet; it goes out at the time asked for (or right away) once approved in Antwork. ' +
  'Tell the user it is waiting for approval. Do not send it again.';

/**
 * A YouTube send held for the channel owner (a routine's run, which has no
 * person in it to say yes): what the agent relays instead.
 */
export const YOUTUBE_CONSENT_HELD_MESSAGE =
  'Prepared, not uploaded: every YouTube upload waits for the channel owner\'s approval, and a routine never uploads on its own. ' +
  'It is waiting in Antwork (`approveUrl`); the owner also gets an email to approve it there. ' +
  'It is not scheduled or published yet; once approved it goes out at the time asked for (or right away).';

/** The success body of an agent send that was held for approval. */
export function agentPendingApprovalBody(
  postId: string,
  platform: string | undefined,
  at: Date,
  youtube?: { workspaceId: string },
) {
  return {
    success: true,
    postId,
    platform: platform ?? null,
    status: 'pending_approval',
    pendingApproval: true,
    requestedFor: at.toISOString(),
    message: youtube ? YOUTUBE_CONSENT_HELD_MESSAGE : PENDING_APPROVAL_MESSAGE,
    ...(youtube ? { youtubeConsentHeld: true, approveUrl: youtubeApprovalUrl(youtube.workspaceId, [postId]) } : {}),
  };
}

/**
 * The agent's next step on a dispatch refusal, where the refusal's own words
 * (shared with Compose and the REST API) leave it implied. Over the limit:
 * without a next step, a conversation can end without sending the post.
 */
export const OVER_LIMIT_NEXT_STEP =
  'Shorten the text with update_post on this same post, keeping what the user meant (ask them if a cut changes it), ' +
  'then send it again. Do not create a new post.';

function dispatchNextStep(refusal: Record<string, unknown>): { nextStep?: string } {
  return refusal.error === 'over_character_limit' ? { nextStep: OVER_LIMIT_NEXT_STEP } : {};
}

/**
 * A `publishPostById` / `scheduleStoredPost` refusal as the agent's internal
 * routes answer it: the coded payloads and statuses the tools relay, which
 * `nextjs_client` raises as `InternalRefusal` (a coded 4xx). Unchanged from
 * when each route wrote them inline.
 */
export async function agentSendRefusal(
  refusal: SendRefusalKind,
  postId: string,
  publishedMessage: string,
  /** The workspace sent from: a plan refusal's link opens its Plan & billing settings. */
  workspaceId?: string | null
): Promise<NextResponse> {
  switch (refusal.kind) {
    case 'published':
      // A machine code, not prose: `nextjs_client` only treats a coded 4xx as a
      // refusal. As prose it became "Failed to publish post <id>" and an
      // `$exception`, and ChatGPT retried an edited, already-live post three
      // times (prd, 2026-10-12).
      //
      // With the post: what to do instead, as update_post answers it (#2696,
      // Iker 2026-11-11): change the text here where the platform allows, edit
      // on the platform (manualEdit, with its link), or create a new post.
      if (refusal.post) {
        return NextResponse.json(publishedPostRefusal(refusal.post, postId, 'post_already_published'), { status: 409 });
      }
      return NextResponse.json({ error: 'post_already_published', message: publishedMessage }, { status: 409 });
    case 'not_bound':
      return NextResponse.json({ error: 'Post is not bound to a platform' }, { status: 400 });
    case 'dispatch':
      // error-reporting: log-only — the post breaks a platform rule (over the
      // limit, media missing or wrong): a product refusal the model relays.
      return NextResponse.json({ ...withAspectFit({ ...refusal.refusal, ...dispatchNextStep(refusal.refusal) }, postId), postId }, { status: 400 });
    case 'pinterest_board':
      return NextResponse.json({ error: refusal.message, code: PINTEREST_BOARD_REQUIRED, postId }, { status: 400 });
    case 'commit': {
      const { error } = refusal;
      if (isDailyCapRefusal(error)) {
        // error-reporting: log-only — the account's daily cap, a product outcome
        return NextResponse.json({ ...(await withWorkspaceOffer(dailyCapRefusalPayload(error, workspaceId), workspaceId)), postId }, { status: 429 });
      }
      if (error instanceof PostQuotaExceededError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        return NextResponse.json({ ...(await withWorkspaceOffer(quotaRefusalPayload(error, workspaceId), workspaceId, error.quota.trialPlan ?? 'builder')), postId }, { status: 429 });
      }
      // error-reporting: log-only — a platform-standing refusal (duplicate or
      // burst on one account): a product outcome. Coded, so the agent's
      // nextjs_client raises InternalRefusal and the tool re-emits it.
      return NextResponse.json({ ...(await withWorkspaceOffer(postingGuardRefusalPayload(error, workspaceId), workspaceId)), postId }, { status: 409 });
    }
  }
}
