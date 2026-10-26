import { NextResponse } from 'next/server';
import { PostQuotaExceededError, quotaRefusalPayload } from './commit-post';
import { dailyCapRefusalPayload, isDailyCapRefusal } from './daily-cap';
import { PINTEREST_BOARD_REQUIRED } from './pinterest-board-gate';
import { postingGuardRefusalPayload } from './posting-guards';
import type { SendRefusalKind } from './publish-post';

/**
 * A `publishPostById` / `scheduleStoredPost` refusal as the agent's internal
 * routes answer it: the coded payloads and statuses the tools relay, which
 * `nextjs_client` raises as `InternalRefusal` (a coded 4xx). Unchanged from
 * when each route wrote them inline.
 */
export function agentSendRefusal(refusal: SendRefusalKind, postId: string, publishedMessage: string): NextResponse {
  switch (refusal.kind) {
    case 'published':
      // A machine code, not prose: `nextjs_client` only treats a coded 4xx as a
      // refusal. As prose it became "Failed to publish post <id>" and an
      // `$exception`, and ChatGPT retried an edited, already-live post three
      // times (prd, 2026-10-12).
      return NextResponse.json({ error: 'post_already_published', message: publishedMessage }, { status: 409 });
    case 'not_bound':
      return NextResponse.json({ error: 'Post is not bound to a platform' }, { status: 400 });
    case 'dispatch':
      // error-reporting: log-only — the post breaks a platform rule (over the
      // limit, media missing or wrong): a product refusal the model relays.
      return NextResponse.json({ ...refusal.refusal, postId }, { status: 400 });
    case 'pinterest_board':
      return NextResponse.json({ error: refusal.message, code: PINTEREST_BOARD_REQUIRED, postId }, { status: 400 });
    case 'commit': {
      const { error } = refusal;
      if (isDailyCapRefusal(error)) {
        // error-reporting: log-only — the account's daily cap, a product outcome
        return NextResponse.json({ ...dailyCapRefusalPayload(error), postId }, { status: 429 });
      }
      if (error instanceof PostQuotaExceededError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        return NextResponse.json({ ...quotaRefusalPayload(error), postId }, { status: 429 });
      }
      // error-reporting: log-only — a platform-standing refusal (duplicate or
      // burst on one account): a product outcome. Coded, so the agent's
      // nextjs_client raises InternalRefusal and the tool re-emits it.
      return NextResponse.json({ ...postingGuardRefusalPayload(error), postId }, { status: 409 });
    }
  }
}
