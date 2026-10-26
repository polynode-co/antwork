import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { countMedia, deleteMedia, listAllMedia, registerMedia } from '@/lib/media/library';

/**
 * The web media page's library route. Authorization lives here (a member of
 * the workspace); the library itself is `src/lib/media/library.ts`, shared
 * with `/api/v1/media`.
 */

export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  const params = await props.params;
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    // authenticatedUserId available for ownership verification if needed

    const workspaceId = params.workspaceId;

    // Check if workspace is soft-deleted
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists || workspaceDoc.data()?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Authorization: caller must belong to this workspace.
    if (!(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json({ error: 'Forbidden - not a member of this workspace' }, { status: 403 });
    }

    // `?count=1` answers "how many" without reading the documents. The
    // settings modal only needs the number, and the free Firestore tier is
    // 50K reads a day: an aggregation costs one read unit per 1000 index
    // entries, where fetching the list costs one per file.
    if (request.nextUrl.searchParams.get('count') === '1') {
      return NextResponse.json({ count: await countMedia(workspaceId) });
    }

    // Get all media for this workspace
    const media = await listAllMedia(workspaceId);

    return NextResponse.json({ media });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media_list', {
      distinctId: authenticatedUserId,
      body: { error: 'Failed to fetch media' },
    });
  }
}

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  const params = await props.params;
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    authenticatedUserId = authResult.userId;

    const workspaceId = params.workspaceId;

    // Check if workspace is soft-deleted
    const workspaceDocPost = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDocPost.exists || workspaceDocPost.data()?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Authorization: caller must belong to this workspace.
    if (!(await isWorkspaceMember(authenticatedUserId, workspaceId))) {
      return NextResponse.json({ error: 'Forbidden - not a member of this workspace' }, { status: 403 });
    }

    const body = await request.json();
    const { url, name, type, size, tags, durationSeconds } = body;

    // Use authenticated user ID instead of body parameter
    const userId = authenticatedUserId;

    if (!url || !name || !type) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    const mediaId = await registerMedia({
      workspaceId,
      userId,
      url,
      name,
      type,
      size,
      tags,
      durationSeconds,
    });

    return NextResponse.json({
      success: true,
      mediaId,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media_save', {
      distinctId: authenticatedUserId,
      body: { error: 'Failed to save media' },
    });
  }
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  const params = await props.params;
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { searchParams } = new URL(request.url);
    const mediaId = searchParams.get('mediaId');

    if (!mediaId) {
      return NextResponse.json(
        { error: 'Media ID is required' },
        { status: 400 }
      );
    }

    // Authorization: caller must belong to this workspace, and the media must
    // belong to it — otherwise any user could delete any media doc by id.
    if (!(await isWorkspaceMember(authResult.userId, params.workspaceId))) {
      return NextResponse.json({ error: 'Forbidden - not a member of this workspace' }, { status: 403 });
    }

    // The web page only offers files no post uses, so it does not ask the
    // library to check; MCP and the API do.
    const result = await deleteMedia(params.workspaceId, mediaId, { refuseInUse: false });
    if (result.status === 'not_found') {
      return NextResponse.json({ error: 'Media not found' }, { status: 404 });
    }
    if (result.status === 'other_workspace') {
      return NextResponse.json({ error: 'Forbidden - media does not belong to this workspace' }, { status: 403 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media_delete', {
      distinctId: authenticatedUserId,
      body: { error: 'Failed to delete media' },
    });
  }
}

