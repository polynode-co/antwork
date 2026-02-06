import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { cancelWorkspaceScheduledTasks } from '@/lib/workspace-hard-delete';
import { verifyAuthOrRespond } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function DELETE(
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

    // Get the workspace to check ownership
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

    // Already soft-deleted
    if (workspaceData?.isActive === false) {
      return NextResponse.json(
        { error: 'Workspace is already deleted' },
        { status: 400 }
      );
    }

    // Cancel all Cloud Tasks immediately to prevent scheduled posts from firing
    try {
      await cancelWorkspaceScheduledTasks(workspaceId);
      console.log(`[Workspace Soft-Delete] Cancelled Cloud Tasks for workspace: ${workspaceId}`);
    } catch (error) {
      console.warn('[Workspace Soft-Delete] Error cancelling Cloud Tasks:', error);
    }

    // Delete all social accounts immediately to prevent token refresh/posting
    try {
      const socialAccountsQuery = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .get();

      for (const accountDoc of socialAccountsQuery.docs) {
        await accountDoc.ref.delete();
      }
      console.log(`[Workspace Soft-Delete] Deleted ${socialAccountsQuery.docs.length} social accounts for workspace: ${workspaceId}`);
    } catch (error) {
      console.warn('[Workspace Soft-Delete] Error deleting social accounts:', error);
    }

    // Soft-delete: mark workspace as inactive with 30-day grace period
    const now = new Date();
    const purgeAfter = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days from now

    await workspaceRef.update({
      isActive: false,
      deletedAt: FieldValue.serverTimestamp(),
      deletedBy: userId,
      purgeAfter: purgeAfter,
      updatedAt: FieldValue.serverTimestamp(),
    });

    console.log(`[Workspace Soft-Delete] Workspace ${workspaceId} soft-deleted by ${userId}, purge after ${purgeAfter.toISOString()}`);

    return NextResponse.json({
      success: true,
      workspaceId,
      purgeAfter: purgeAfter.toISOString(),
      message: 'Workspace scheduled for deletion. You have 30 days to restore it.',
    });

  } catch (error) {
    console.error('Error deleting workspace:', error);
    return NextResponse.json(
      {
        error: 'Failed to delete workspace',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
