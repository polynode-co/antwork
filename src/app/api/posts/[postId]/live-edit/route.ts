import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { editPublishedPost } from '@/lib/posts/edit-published-post';
import { liveEditRefusalAnswer } from '@/lib/posts/live-edit-refusals';
import { getAdminDb } from '@/lib/firebase-admin';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { youtubeForceSslRequestedFor } from '@/lib/socials/youtube-scopes';
import { readYouTubeConfig } from '@/lib/platforms/youtube/config';

/**
 * GET /api/posts/[postId]/live-edit — what the post details dialog may offer
 * on a published YouTube video (#2766), decided here so the browser never
 * learns which accounts the scope gate lets through.
 *
 * 200: { youtube: { available: boolean, thumbnail: boolean, delete: boolean, title?: string } };
 * `available` false until the channel's owner is asked for `youtube.force-ssl`;
 * `thumbnail` true on every YouTube post, since `thumbnails.set` needs only
 * `youtube.upload` (#3568); `delete` is the same gate as `available`, read by
 * the delete dialog's "Also delete from YouTube" (`videos.delete` needs it, #3669).
 */
export async function GET(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const { postId } = await props.params;
  let userId: string;
  try {
    ({ userId } = await verifyAuth(request));
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401, which is the check working
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('posts').doc(postId).get();
    const post = snap.exists ? (snap.data() ?? {}) : null;
    if (!post || post.deletedAt || !(await isWorkspaceMember(userId, post.workspaceId))) {
      return NextResponse.json({ error: 'Post not found.', code: 'post_not_found' }, { status: 404 });
    }
    if (post.platform !== 'youtube') return NextResponse.json({ youtube: { available: false, thumbnail: false, delete: false } });
    const workspace = (await db.collection('workspaces').doc(String(post.workspaceId)).get()).data() ?? {};
    const available = youtubeForceSslRequestedFor(typeof workspace.ownerId === 'string' ? workspace.ownerId : null);
    const config = readYouTubeConfig(post.platformMetadata, String(post.accountId ?? ''));
    return NextResponse.json({ youtube: { available, thumbnail: true, delete: available, ...(config.title ? { title: config.title } : {}) } });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.live_edit_options', { body: { error: 'Failed to read the post.' }, postId });
  }
}

/**
 * POST /api/posts/[postId]/live-edit — change a published post's text on the
 * platform itself, from the post details dialog (`editPublishedPost`).
 *
 * Body: { text?: string, youtube?: { title?, description?, tags?, defaultAudioLanguage?, captions?, playlist?, thumbnailUrl? } }:
 * `text` everywhere, `youtube` on a YouTube video (#2766), at least one.
 * 200: { success, postId, platform, editedAt, publishedUrl?, youtube? }.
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
    const youtube = body?.youtube;
    const hasYouTube = typeof youtube === 'object' && youtube !== null && !Array.isArray(youtube);
    if (typeof body?.text !== 'string' && !hasYouTube) {
      return NextResponse.json({ error: '`text` must be a string.', code: 'invalid_body' }, { status: 400 });
    }
    const outcome = await editPublishedPost({
      postId,
      actorId: userId,
      ...(typeof body?.text === 'string' ? { text: body.text } : {}),
      ...(hasYouTube ? { youtube: youtube as Record<string, unknown> } : {}),
      surface: 'web',
    });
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
      ...(outcome.youtube ? { youtube: outcome.youtube } : {}),
      ...(outcome.publishedUrl ? { publishedUrl: outcome.publishedUrl } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.live_edit', { body: { error: 'Failed to edit the post.' }, postId });
  }
}
