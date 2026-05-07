import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuth } from '@/lib/api-auth';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { Timestamp } from 'firebase-admin/firestore';

const PURGE_AFTER_DAYS = 30;

export async function DELETE(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth(request));
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const workspaceId = params.workspaceId;
  const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
  const workspaceDoc = await workspaceRef.get();

  if (!workspaceDoc.exists) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  const workspace = workspaceDoc.data() ?? {};

  if (workspace.ownerId !== userId) {
    return NextResponse.json(
      { error: 'Only the workspace owner can delete this workspace.' },
      { status: 403 }
    );
  }

  if (workspace.isActive === false) {
    return NextResponse.json({ ok: true, alreadyDeleted: true });
  }

  const now = Timestamp.now();
  const purgeAfter = Timestamp.fromMillis(
    now.toMillis() + PURGE_AFTER_DAYS * 24 * 60 * 60 * 1000
  );

  // Cancel Cloud Tasks for any scheduled posts in this workspace so we don't
  // publish from a workspace the user just deleted.
  try {
    const scheduledPosts = await adminDb
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('status', '==', 'scheduled')
      .get();

    for (const postDoc of scheduledPosts.docs) {
      const postData = postDoc.data();
      const cloudTaskNames = postData?.cloudTaskNames as
        | Record<string, string>
        | undefined;
      const legacyTaskName = postData?.cloudTaskName as string | undefined;

      if (cloudTaskNames && Object.keys(cloudTaskNames).length > 0) {
        await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
      } else if (legacyTaskName) {
        await CloudTasksService.cancelScheduledPost(legacyTaskName);
      }
    }
  } catch (error) {
    // Don't block the delete on task-cancellation failures — log and continue.
    console.warn(
      `[DELETE workspace ${workspaceId}] Failed to cancel scheduled-post tasks:`,
      error
    );
  }

  await workspaceRef.update({
    isActive: false,
    deletedAt: now,
    deletedBy: userId,
    purgeAfter,
    updatedAt: now,
  });

  // If the user had this workspace pinned as default or last-used, clear those
  // pointers so the next sign-in / refresh picks a still-existing workspace.
  try {
    const userRef = adminDb.collection('users').doc(userId);
    const userDoc = await userRef.get();
    const userData = userDoc.data() ?? {};
    const updates: Record<string, unknown> = {};
    if (userData.lastWorkspaceId === workspaceId) updates.lastWorkspaceId = null;
    if (userData.defaultWorkspaceId === workspaceId)
      updates.defaultWorkspaceId = null;
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = now;
      await userRef.update(updates);
    }
  } catch (error) {
    console.warn(
      `[DELETE workspace ${workspaceId}] Failed to clear user pointers:`,
      error
    );
  }

  return NextResponse.json({ ok: true });
}
