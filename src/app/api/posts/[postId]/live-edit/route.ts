import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { editPublishedPost } from '@/lib/posts/edit-published-post';
import { liveEditRefusalAnswer } from '@/lib/posts/live-edit-refusals';

/**
 * POST /api/posts/[postId]/live-edit — change a published post's text on the
 * platform itself, from the post details dialog (`editPublishedPost`).
 *
 * Body: { text: string }.
 * 200: { success, postId, platform, editedAt, publishedUrl? }.
 * Refusals carry a `code` (`live-edit-refusals.ts`): 400 `invalid_body` /
 * `invalid_text`, 403, 404, 409 `edit_not_supported_on_platform` and the
 * like, 502 `platform_error` when the platform said no.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const { postId } = await props.params;
  let userId: string;
  try {
    ({ userId } = await verifyAuth(request));
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401, which is the check working
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.text !== 'string') {
      return NextResponse.json({ error: '`text` must be a string.', code: 'invalid_body' }, { status: 400 });
    }
    const outcome = await editPublishedPost({ postId, actorId: userId, text: body.text, surface: 'web' });
    if (!outcome.ok) {
      // error-reporting: log-only — a refusal is a product outcome, answered with its code.
      const answer = liveEditRefusalAnswer(outcome.refusal);
      return NextResponse.json({ error: answer.message, code: answer.code }, { status: answer.status });
    }
    return NextResponse.json({
      success: true,
      postId: outcome.postId,
      platform: outcome.platform,
      editedAt: outcome.editedAt,
      ...(outcome.publishedUrl ? { publishedUrl: outcome.publishedUrl } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.live_edit', { body: { error: 'Failed to edit the post.' }, postId });
  }
}
