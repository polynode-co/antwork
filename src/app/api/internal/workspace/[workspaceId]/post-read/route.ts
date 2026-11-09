import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { agentReadPost } from '@/lib/posts/agent-post-reads';

/**
 * POST /api/internal/workspace/[workspaceId]/post-read
 *
 * Called by the agent service (OIDC auth) for MCP `get_post` once
 *: `agentReadPost` in
 * `src/lib/posts/agent-post-reads.ts`, the post and, when it is published,
 * its metric cells (what `post-metrics` answers) in one call. The agent signs
 * media URLs and adds the links, `platformOptions` and its stamps.
 *
 * Body: { actorId, postId }
 * 200:  { post, metricCells: {postId, platform, metrics, fetchedAt} | null, settingsRequired? }
 *       | { deleted } — a soft-deleted post's tombstone (`deletedPostTombstone`).
 * 404:  { error: 'post_not_found' } — missing (a hard-deleted post leaves nothing), or another workspace's.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; postId?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId || typeof body.postId !== 'string' || !body.postId) {
      // error-reporting: log-only — a malformed request from the agent, refused with a code.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId and postId are required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const read = await agentReadPost(workspaceId, body.postId);
    if (!read) {
      // error-reporting: log-only — a post the caller cannot see; the tool says "Post not found."
      return NextResponse.json({ error: 'post_not_found', message: 'Post not found.' }, { status: 404 });
    }
    return NextResponse.json(read);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.post_read', {
      body: { error: 'Failed to read the post.' },
      workspaceId,
    });
  }
}
