import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { FIT_MODES, type FitMode } from '@/lib/media/fit-image';
import { fitPostMedia } from '@/lib/posts/fit-post-media';

/** As the post-media route: the agent's upload-ticket bound. */
const MAX_POSTS = 20;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string');

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was written.
const invalid = (message: string) =>
  NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/post-media-fit
 *
 * Called by the agent service (OIDC auth) for `add_media(fit=…)`: each post's
 * images that its platform refuses for their aspect ratio are replaced by a
 * fitted copy (`fitPostMedia`); `mediaUrls` (library files) are appended first.
 *
 * Body: { postIds: string[], mode: 'crop' | 'pad', mediaUrls?: string[], actorId: string }
 * 200:  { attached, notAttached, publishBlockers, originalityWarning?,
 *         fitted: [{postId, from, url, mediaId, width, height}], fitNotes: [{postId, url?, reason, message}] }
 * 400:  `media_not_in_library`, `too_many_posts`, `invalid_arguments`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { postIds?: unknown; mediaUrls?: unknown; mode?: unknown; actorId?: unknown };
    const { postIds, mode, actorId } = body;
    const mediaUrls = body.mediaUrls ?? [];

    if (!isStringList(postIds) || postIds.length === 0) return invalid('postIds must be a non-empty list of post ids.');
    if (!isStringList(mediaUrls)) return invalid('mediaUrls must be a list of URLs.');
    if (!FIT_MODES.includes(mode as FitMode)) return invalid("mode must be 'crop' or 'pad'.");
    if (typeof actorId !== 'string' || !actorId) return invalid('actorId is required.');
    if (postIds.length > MAX_POSTS) {
      // error-reporting: log-only — the batch bound, a refusal the model splits.
      return NextResponse.json(
        { error: 'too_many_posts', message: `One call fits media on at most ${MAX_POSTS} posts.` },
        { status: 400 },
      );
    }
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    const outcome = await fitPostMedia({ workspaceId, actorId, postIds, mode: mode as FitMode, addUrls: mediaUrls });
    if (!outcome.ok) {
      // error-reporting: log-only — a file outside the workspace library, a
      // product refusal: the model imports it with add_media(url=...).
      return NextResponse.json(outcome.refusal, { status: 400 });
    }
    const { attached, notAttached, publishBlockers, originalityWarning, fitted, fitNotes } = outcome;
    return NextResponse.json({
      attached,
      notAttached,
      publishBlockers,
      ...(originalityWarning ? { originalityWarning } : {}),
      fitted,
      fitNotes,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.post_media_fit', {
      body: { error: 'Failed to fit media' },
      workspaceId,
    });
  }
}
