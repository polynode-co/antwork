import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { attachMedia, type AttachMode } from '@/lib/posts/attach-media';
import { withAspectFit } from '@/lib/posts/aspect-fit-hint';

/**
 * Posts one call may attach to: the agent's upload ticket stores the ids, so
 * its bound (`MAX_TICKET_POSTS` in agent-service `uploads/tickets.py`) is this one.
 */
const MAX_POSTS = 20;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string');

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was written.
const invalid = (message: string) =>
  NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/post-media
 *
 * Called by the agent service (OIDC auth) for `attach_media`, the attach step
 * of `add_media`, and the upload ticket. Writes through `attachMedia`, the one
 * server-side writer of `content.mediaUrls` for those paths.
 *
 * Body: { postIds: string[], mediaUrls: string[], mode: 'append' | 'replace', actorId: string }
 * 200:  { attached, notAttached: [{postId, reason, message}], publishBlockers: {postId: blocker},
 *         originalityWarning?: {message, reusedIn} }
 *
 * A target fails alone, inside a 200. Whole-request refusals are coded 4xx so
 * the agent's `nextjs_client` raises `InternalRefusal` and the tool returns the
 * payload: `media_not_in_library` (replace mode), `too_many_posts`,
 * `invalid_arguments`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      postIds?: unknown;
      mediaUrls?: unknown;
      mode?: unknown;
      actorId?: unknown;
    };
    const { postIds, mediaUrls, mode, actorId } = body;

    if (!isStringList(postIds) || postIds.length === 0) return invalid('postIds must be a non-empty list of post ids.');
    if (!isStringList(mediaUrls)) return invalid('mediaUrls must be a list of URLs.');
    if (mode !== 'append' && mode !== 'replace') return invalid("mode must be 'append' or 'replace'.");
    if (typeof actorId !== 'string' || !actorId) return invalid('actorId is required.');
    if (mode === 'replace' && postIds.length !== 1) return invalid("mode 'replace' sets one post's media; pass one post id.");
    if (postIds.length > MAX_POSTS) {
      // error-reporting: log-only — the batch bound, a refusal the model splits.
      return NextResponse.json(
        { error: 'too_many_posts', message: `One call attaches to at most ${MAX_POSTS} posts.` },
        { status: 400 },
      );
    }

    // The actor the agent resolved the workspace for must belong to it.
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    const outcome = await attachMedia({
      postIds,
      urls: mediaUrls,
      mode: mode as AttachMode,
      actorId,
      workspaceId,
      ideas: true,
    });
    if (!outcome.ok) {
      // error-reporting: log-only — a file outside the workspace library, a
      // product refusal: the model imports it with add_media(url=...).
      return NextResponse.json(outcome.refusal, { status: 400 });
    }
    const { attached, notAttached, publishBlockers, originalityWarning, ideas, awaitingSend } = outcome;
    // An image the platform refuses for its ratio comes with `fixWith`:
    // add_media(fit=…) on the post (with the image, when it was not added).
    return NextResponse.json({
      attached,
      notAttached: notAttached.map((n) =>
        n.refusal ? { ...n, refusal: withAspectFit(n.refusal, n.postId, String(n.refusal.mediaUrl ?? '') || undefined) } : n,
      ),
      publishBlockers: Object.fromEntries(
        Object.entries(publishBlockers).map(([postId, blocker]) => [postId, withAspectFit(blocker, postId)]),
      ),
      ...(originalityWarning ? { originalityWarning } : {}),
      ...(ideas?.length ? { ideas } : {}),
      // A held ChatGPT send this file completed: sent now, or why not (#3555).
      ...(awaitingSend?.length ? { awaitingSend } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.post_media', {
      body: { error: 'Failed to attach media' },
      workspaceId,
    });
  }
}
