import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyAuthOrRespond } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { workspaceId } = params;
    const userId = authResult.userId;

    // Get the workspace
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspaceData = workspaceDoc.data();

    // Verify ownership
    if (workspaceData?.ownerId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // Confirm workspace is soft-deleted
    if (workspaceData?.isActive !== false) {
      return NextResponse.json(
        { error: 'Workspace is not deleted' },
        { status: 400 }
      );
    }

    // Check grace period hasn't expired
    const purgeAfter = workspaceData?.purgeAfter?.toDate?.()
      || (workspaceData?.purgeAfter ? new Date(workspaceData.purgeAfter) : null);

    if (purgeAfter && purgeAfter <= new Date()) {
      return NextResponse.json(
        { error: 'Grace period has expired. This workspace can no longer be restored.' },
        { status: 410 }
      );
    }

    // Restore workspace: set active and remove soft-delete fields
    await workspaceRef.update({
      isActive: true,
      deletedAt: FieldValue.delete(),
      deletedBy: FieldValue.delete(),
      purgeAfter: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Flip scheduled posts to draft (their Cloud Tasks were cancelled during soft-delete)
    try {
      const postsQuery = await adminDb.collection('posts')
        .where('workspaceId', '==', workspaceId)
        .where('status', '==', 'scheduled')
        .get();

      for (const postDoc of postsQuery.docs) {
        await postDoc.ref.update({
          status: 'draft',
          cloudTaskName: FieldValue.delete(),
          cloudTaskNames: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      console.log(`[Workspace Restore] Moved ${postsQuery.docs.length} scheduled posts to draft for workspace: ${workspaceId}`);
    } catch (error) {
      console.warn('[Workspace Restore] Error updating posts to draft:', error);
    }

    console.log(`[Workspace Restore] Workspace ${workspaceId} restored by ${userId}`);

    return NextResponse.json({
      success: true,
      workspaceId,
      message: 'Workspace restored successfully. Social accounts will need to be reconnected.',
    });

  } catch (error) {
    console.error('Error restoring workspace:', error);
    return NextResponse.json(
      {
        error: 'Failed to restore workspace',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
