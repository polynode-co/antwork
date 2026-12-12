import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { sendRefusal } from '@/lib/api-v1/commit-refusals';
import { isDocumentId } from '@/lib/firestore-ids';
import { approveYouTubePosts, MAX_APPROVE_POSTS, youtubeApprovalRows } from '@/lib/platforms/youtube/approve-youtube';

/**
 * The YouTube approval page's two calls (`youtube-approval/page.tsx`).
 *
 * GET `?workspaceId=…&posts=a,b`: each post's upload summary (video, title,
 * description start, visibility, made for kids, disclosure, playlist, time).
 * POST `{workspaceId, postIds}`: the signed-in member's yes to those uploads,
 * recorded as consent with source `app`, each post then sent the way it was
 * asked for (`approveYouTubePosts`).
 *
 * 403 `forbidden` when the caller may not send posts in the workspace.
 */

function parseIds(value: unknown): string[] | null {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : null;
  if (!list) return null;
  const ids = list.map((v) => String(v).trim()).filter(Boolean);
  if (!ids.length || ids.length > MAX_APPROVE_POSTS || !ids.every(isDocumentId)) return null;
  return Array.from(new Set(ids));
}

async function auth(request: NextRequest): Promise<string | null> {
  try {
    return (await verifyAuth(request)).userId;
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401, the check working.
    return null;
  }
}

export async function GET(request: NextRequest) {
  const userId = await auth(request);
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const workspaceId = request.nextUrl.searchParams.get('workspaceId') ?? '';
  const ids = parseIds(request.nextUrl.searchParams.get('posts'));
  if (!isDocumentId(workspaceId) || !ids) {
    return NextResponse.json({ error: 'workspaceId and posts are required.', code: 'invalid_body' }, { status: 400 });
  }
  try {
    const rows = await youtubeApprovalRows(userId, workspaceId, ids);
    // error-reporting: log-only — not a member who may send posts: a product outcome.
    if (!rows) return NextResponse.json({ error: 'You cannot send posts in this workspace.', code: 'forbidden' }, { status: 403 });
    return NextResponse.json({ posts: rows });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.youtube_approval.read', {
      body: { error: 'Failed to load the posts.' },
      distinctId: userId,
      workspaceId,
    });
  }
}

export async function POST(request: NextRequest) {
  const userId = await auth(request);
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = (await request
    .json()
    // error-reporting: log-only — an unreadable approval body is refused as invalid_body just after.
    .catch(() => null)) as Record<string, unknown> | null;
  const workspaceId = typeof body?.workspaceId === 'string' ? body.workspaceId : '';
  const ids = parseIds(body?.postIds);
  if (!isDocumentId(workspaceId) || !ids) {
    return NextResponse.json({ error: 'workspaceId and postIds are required.', code: 'invalid_body' }, { status: 400 });
  }
  try {
    const results = await approveYouTubePosts(userId, workspaceId, ids);
    // error-reporting: log-only — not a member who may send posts: a product outcome.
    if (!results) return NextResponse.json({ error: 'You cannot send posts in this workspace.', code: 'forbidden' }, { status: 403 });
    return NextResponse.json({
      posts: results.map((r) => {
        if (r.ok) return r;
        if (!r.refusal) return { postId: r.postId, ok: false, reason: r.reason };
        // The send's own refusal (quota, daily cap, a platform rule), worded as the API words it.
        const sent = sendRefusal(r.refusal);
        return { postId: r.postId, ok: false, reason: 'send', code: sent.code, error: sent.message };
      }),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.youtube_approval.approve', {
      body: { error: 'Failed to approve the posts.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
