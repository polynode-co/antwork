import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuth, verifyAuthOrRespond } from '@/lib/api-auth';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { Timestamp } from 'firebase-admin/firestore';
import { LAST_WORKSPACE } from '@/lib/workspace-errors';
import { serverErrorResponse } from '@/lib/api-error';
import { workspaceAccess } from '@/lib/workspace-access';
import { can } from '@/lib/workspace-roles';
import { editWorkspace, WORKSPACE_EDIT_FIELDS } from '@/lib/workspaces/update-workspace';
import { checkRequireApproval } from '@/lib/workspaces/approval-setting';
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription';
import { syncAccountQuantity } from '@/lib/billing/account-subscription';
import { reportServerError } from '@/lib/server-error-reporting';
import { releasedAccountFields } from '@/lib/socials/account-billing';
import { isGivenBackAccount } from '@/lib/socials/billable-account';
import { youtubeDeletionStamp } from '@/lib/youtube-data/stamp';

const PURGE_AFTER_DAYS = 30;

/**
 * PATCH /api/workspace/[workspaceId] — the web app's workspace edit: the
 * identity modal, the in-place rename and the create modal's logo step.
 *
 * Body: any of { name, website, logoUrl, timezone, preferredTimes, tagOutboundLinks, requireApproval };
 * `requireApproval` is this route's alone (`approval-setting.ts`): turning it
 * on needs the owner's plan to have approvals (Agency), 403
 * `approvals_not_on_plan` otherwise.
 * `""` clears a website or logo. Runs `editWorkspace`, the function MCP
 * `update_workspace` and `PATCH /api/v1/workspaces/{id}` run, so all three
 * refuse the same input and bump `brandVersion` the same way. The browser used
 * to write the document itself (`DatabaseService.updateWorkspace` on the client
 * SDK); firestore.rules now deny that.
 *
 * 200: { updatedFields, workspace }. 400: { error: message, code, param? }.
 * 403: not a member, or (`code: role_forbidden`) an editor in an Agency
 * workspace, where settings are the owner's and admins'. On other plans any
 * member may edit, as the rules allowed before.
 */
export async function PATCH(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string;
  try {
    ({ userId } = await verifyAuth(request));
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401,
    // which is the check working
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const access = await workspaceAccess(userId, workspaceId);
    if (!access) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!can(access.role, 'edit_settings', access.rolesOn)) {
      // error-reporting: log-only — an Agency editor asking for an admin's edit, refused with a code.
      return NextResponse.json({ error: 'Forbidden', code: 'role_forbidden' }, { status: 403 });
    }
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Body must be a JSON object.', code: 'invalid_body' }, { status: 400 });
    }
    const approval = await checkRequireApproval(workspaceId, body.requireApproval);
    if (!approval.ok) {
      // error-reporting: log-only — a bad value or a plan without approvals; the form says which.
      const status = approval.code === 'approvals_not_on_plan' ? 403 : 400;
      return NextResponse.json({ error: approval.message, code: approval.code, param: approval.param }, { status });
    }
    const input = Object.fromEntries(WORKSPACE_EDIT_FIELDS.filter((f) => f in body).map((f) => [f, body[f]]));
    const result = await editWorkspace(workspaceId, input, approval);
    if (!result.ok) {
      // error-reporting: log-only — a field the rules refuse; the form says which.
      return NextResponse.json({ error: result.message, code: result.code, param: result.param }, { status: 400 });
    }
    return NextResponse.json({ updatedFields: result.updatedFields, workspace: result.workspace });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.update', {
      body: { error: 'Failed to update the workspace.' },
      workspaceId,
      distinctId: userId,
    });
  }
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  // Deleting a workspace is refused to a session that was signed out elsewhere.
  const auth = await verifyAuthOrRespond(request, { checkRevoked: true });
  if (auth instanceof NextResponse) return auth;
  const userId = auth.userId;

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

  // An account must always keep one workspace. Deleting the last one used to
  // "succeed" and then strand the user in a loop: /home sees an empty list and
  // sends them to /workspace/new, which provisions a fresh empty workspace
  // named "My brand". So the delete read as a no-op while it had in fact
  // soft-deleted every post, account and media item behind it. The modal
  // disables the button for this case; this is the boundary that actually
  // holds, for a stale client, a race between two tabs, or a direct call.
  const activeOwned = await adminDb
    .collection('workspaces')
    .where('ownerId', '==', userId)
    .where('isActive', '==', true)
    .limit(2)
    .get();

  if (activeOwned.size <= 1) {
    return NextResponse.json(
      {
        error:
          'This is your only workspace. Create another one before deleting this one.',
        code: LAST_WORKSPACE,
      },
      { status: 409 }
    );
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
      const cloudTaskName = postData?.cloudTaskName as string | undefined;
      if (cloudTaskName) {
        await CloudTasksService.cancelScheduledPost(cloudTaskName);
      }
    }
  } catch (error) {
    // error-reporting: log-only — cancelling a task that has already run or
    // expired is the expected case
    // Don't block the delete on task-cancellation failures — log and continue.
    console.warn(
      `[DELETE workspace ${workspaceId}] Failed to cancel scheduled-post tasks:`,
      error
    );
  }

  // Its YouTube channels are disconnected in the same write: their tokens go
  // now, the rest of their data with the sweep (`youtube-data/stamp.ts`).
  const channels = await adminDb
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('platform', '==', 'youtube')
    .get();
  const batch = adminDb.batch();
  batch.update(workspaceRef, {
    isActive: false,
    deletedAt: now,
    deletedBy: userId,
    purgeAfter,
    updatedAt: now,
  });
  for (const channel of channels.docs) {
    const fields = {
      ...(isGivenBackAccount(channel.data()) ? {} : releasedAccountFields()),
      ...youtubeDeletionStamp(channel.data(), 'workspace_deleted'),
    };
    if (Object.keys(fields).length > 0) batch.update(channel.ref, fields);
  }
  await batch.commit();

  // Its accounts stop counting against the owner's limit from here
  // (`withoutDeletedWorkspaces`, #3583), so give the room back as a
  // disconnect does: a paused account elsewhere comes back, and the account
  // quantity and extra-account item drop. Best-effort: the delete is done,
  // and `cron/billing-reconcile` repairs any Stripe drift.
  try {
    await enforcePlanAccountLimit(userId);
  } catch (error) {
    await reportServerError(error, 'billing.plans_on_workspace_delete', { distinctId: userId });
  }
  try {
    await syncAccountQuantity(userId);
  } catch (error) {
    await reportServerError(error, 'billing.sync_on_workspace_delete', { distinctId: userId });
  }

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
    // error-reporting: log-only — best-effort cleanup that must not block the
    // delete it follows
    console.warn(
      `[DELETE workspace ${workspaceId}] Failed to clear user pointers:`,
      error
    );
  }

  return NextResponse.json({ ok: true });
}
