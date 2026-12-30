import { NextRequest, NextResponse } from 'next/server';
import { xUsageNotice } from '@/lib/posts/x-allowance';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { serverErrorResponse } from '@/lib/api-error';
import { publishPostById } from '@/lib/posts/publish-post';
import { agentPendingApprovalBody, agentSendRefusal } from '@/lib/posts/send-refusal-payload';
import { accountDispatchRefusal, postAccountId } from '@/lib/posts/account-guard';
import { internalActorRefusal } from '@/lib/mcp/internal-actor';
import { recordRoutinePosts, routineGate } from '@/lib/routines/routines';
import { routineAgentRefusal } from '@/lib/routines/http';
import { firstCommentCheck } from '@/lib/comments/first-comment-plan';
import { youtubeExtrasCheck } from '@/lib/platforms/youtube/extras-notice';
import { holdBeforeSend, holdOnRefusal } from '@/lib/posts/awaiting-media';
import { agentYouTubeOptions } from '@/lib/platforms/youtube/consent-input';

const adminDb = getAdminDb();

const PUBLISHED_MESSAGE =
  'This post is already published. Edits made after publishing do not change the live post; to publish again, create a new post.';

/**
 * POST /api/internal/workspace/[workspaceId]/publish-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to publish a post immediately.
 * A thin caller of `publishPostById` (`src/lib/posts/publish-post.ts`), the
 * sequence `POST /api/v1/posts/{id}/publish` shares; this route keeps the
 * workspace check and the payloads the tools relay.
 *
 * `routineId` (with `client`): a routine run's publish, held to the routine's
 * mode and accounts (`routineGate`, 409 `routine_*`) and recorded on its run.
 *
 * `youtubeConsent: {userConsented: true, client?, batchSize?}`: the user's yes
 * in their AI conversation to this YouTube post's summary (MCP
 * `youtube_consent`); without it a YouTube post answers
 * `youtube_consent_needed`, and a routine's is held for the owner
 * (`agentYouTubeOptions`, `youtube-send-gate.ts`).
 *
 * Body: { postId: string, actorId: string, tiktokSettings?: object, routineId?: string, awaitMedia?: true } — a
 * TikTok post's choices, as the user answered them in the chat (MCP
 * `tiktok_settings`). `awaitMedia`: the caller is ChatGPT, whose images often
 * cannot reach Antwork; a post refused for its missing media, or whose
 * upload never arrived, is held and publishes once the image is added
 * (`awaiting-media.ts`, #3555), answered with `awaitingMedia`. The actor must be a member allowed to send posts
 * (`internalActorRefusal`: 403 `not_a_member`); then the account check
 * (`accountDispatchRefusal`) runs, its reconnect links signed for the actor.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  // Basic auth check (OIDC token from agent service)
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId, actorId, tiktokSettings, routineId, client, awaitMedia, youtubeConsent } = await request.json();
    if (!postId) {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
    }
    const actorRefusal = await internalActorRefusal(actorId, params.workspaceId, 'send_post');
    if (actorRefusal) return actorRefusal;

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (routineId != null && (typeof routineId !== 'string' || !routineId)) {
      return NextResponse.json({ error: 'invalid_arguments', message: 'routineId must be a string.' }, { status: 400 });
    }
    if (routineId) {
      const gate = await routineGate({
        routineId,
        workspaceId: params.workspaceId,
        action: 'publish',
        accountIds: [String(postAccountId(postData) ?? '')],
      });
      // error-reporting: log-only — the routine's own mode, a refusal the model relays.
      if (!gate.ok) return routineAgentRefusal(gate);
    }

    const accountRefusal = await accountGuard(params.workspaceId, postData, actorId, 'publish');
    if (accountRefusal) return accountRefusal;

    // ChatGPT (`awaitMedia`, #3555): a post whose image never arrived is held
    // until it does, not sent without it (`awaiting-media.ts`).
    const hold = awaitMedia === true ? { postId, post: postData, workspaceId: params.workspaceId, action: 'publish' as const, actorId, tiktokSettings } : null;
    if (hold) {
      const held = await holdBeforeSend(hold);
      // error-reporting: log-only — held for its image: a product outcome the model relays with its link.
      if (held) return NextResponse.json(held, { status: 409 });
    }

    const outcome = await publishPostById({
      postId,
      post: postData,
      workspaceId: params.workspaceId,
      surface: 'internal_publish',
      tiktokSettings,
      actorId: typeof actorId === 'string' && actorId ? actorId : undefined,
      youtube: agentYouTubeOptions({ youtubeConsent, routineId, actorId, client }),
    });
    if (!outcome.ok) {
      const held = hold ? await holdOnRefusal(outcome.refusal, hold) : null;
      // error-reporting: log-only — media missing, held for it: a product refusal the model relays with its link.
      if (held) return NextResponse.json(held, { status: 400 });
      return agentSendRefusal(outcome.refusal, postId, PUBLISHED_MESSAGE, params.workspaceId);
    }
    const { platform } = outcome;
    if (outcome.pendingApproval) {
      return NextResponse.json(
        agentPendingApprovalBody(postId, platform, outcome.at, outcome.youtubeConsent ? { workspaceId: params.workspaceId } : undefined),
      );
    }

    if (routineId) {
      await recordRoutinePosts({ routineId, kind: 'published', postIds: [postId], client: typeof client === 'string' ? client : null });
    }

    return NextResponse.json({
      success: true,
      postId,
      platform,
      message: 'Post queued for immediate publishing',
      // At 80% of the X fair-use ceiling or past it (#2725).
      ...(platform === 'x' ? await xUsageNotice(postData.ownerId as string | undefined) : {}),
      // A first comment the publish will not post, said as on a schedule (#493).
      ...((await firstCommentCheck(params.workspaceId, {
        actorId: typeof actorId === 'string' && actorId ? actorId : null,
      })(postData.platformMetadata, postAccountId(postData))) ?? {}),
      // A playlist or captions the publisher will skip (no youtube.force-ssl yet, #3460).
      ...((await youtubeExtrasCheck(params.workspaceId)(platform, postData.platformMetadata, postAccountId(postData))) ?? {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.publish_post', {
      body: { error: 'Failed to publish post' },
      workspaceId: params.workspaceId,
    });
  }
}

/** The account check, first after the actor's: an account that cannot post makes every other answer moot. */
async function accountGuard(workspaceId: string, post: Record<string, unknown>, actorId: unknown, verb: string) {
  if (typeof actorId !== 'string' || !actorId) return null;
  const refusal = await accountDispatchRefusal(workspaceId, postAccountId(post), actorId, verb);
  // error-reporting: log-only — the account cannot post: a product refusal the model relays with its link.
  return refusal ? NextResponse.json(refusal, { status: 409 }) : null;
}
