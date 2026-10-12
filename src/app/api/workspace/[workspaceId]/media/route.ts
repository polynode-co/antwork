import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { adminDb } from '@/lib/firebase-admin';
import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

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

    const mediaQuery = adminDb
      .collection('media')
      .where('workspaceId', '==', workspaceId)
      .orderBy('uploadedAt', 'desc');

    // `?count=1` answers "how many" without reading the documents. The
    // settings modal only needs the number, and the free Firestore tier is
    // 50K reads a day: an aggregation costs one read unit per 1000 index
    // entries, where fetching the list costs one per file.
    if (request.nextUrl.searchParams.get('count') === '1') {
      const agg = await mediaQuery.count().get();
      return NextResponse.json({ count: agg.data().count });
    }

    // Get all media for this workspace
    const mediaSnapshot = await mediaQuery.get();

    const media = mediaSnapshot.docs.map((doc: DocumentSnapshot) => ({
      id: doc.id,
      ...doc.data(),
      uploadedAt: doc.data()?.uploadedAt?.toDate?.()?.toISOString() || new Date().toISOString(),
    }));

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

    // Create media record.
    //
    // `durationSeconds` is only written when the client actually measured it
    // (videos, decodable container). It is deliberately absent rather than 0
    // otherwise: the platform duration checks refuse only on a number they
    // read, and a zero would read as "no length" everywhere downstream, not as
    // "unknown".
    const mediaDoc: Record<string, unknown> = {
      workspaceId,
      url,
      name,
      type,
      size: size || 0,
      uploadedAt: new Date(),
      uploadedBy: userId,
      usedInPosts: 0,
      tags: tags || [],
    };
    if (typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0) {
      mediaDoc.durationSeconds = durationSeconds;
    }

    const mediaRef = await adminDb.collection('media').add(mediaDoc);

    return NextResponse.json({ 
      success: true, 
      mediaId: mediaRef.id 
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

    const mediaDoc = await adminDb.collection('media').doc(mediaId).get();
    if (!mediaDoc.exists) {
      return NextResponse.json({ error: 'Media not found' }, { status: 404 });
    }
    if (mediaDoc.data()?.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Forbidden - media does not belong to this workspace' }, { status: 403 });
    }

    // Delete media record
    await adminDb.collection('media').doc(mediaId).delete();

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media_delete', {
      distinctId: authenticatedUserId,
      body: { error: 'Failed to delete media' },
    });
  }
}

