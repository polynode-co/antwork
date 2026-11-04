import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { notifyClientsOfPendingPosts } from '@/lib/client-links/notify';
import { queueSlack } from '@/lib/slack/deliver';
import type { ApprovalIntent, PostApproval } from '@/types/database';

/**
 * The approvals gate (Agency): a workspace with `settings.requireApproval`
 * holds every send until a person approves it.
 *
 * `commitPost` asks `approvalHold` before it commits. A held send is written
 * as `pending_approval` with what the sender asked for (`intent`: now, or at a
 * time), any Cloud Task the post already had is cancelled, and nothing is
 * charged: a pending post holds no quota slot and no daily-cap room, which
 * `approvePost` (`approve-post.ts`) spends when it replays the intent.
 *
 * A post whose `approval.state` is `approved` passes, and so does a retry of
 * it: the approval stays on the post until its text, media or account change
 * (`updatePost` deletes it).
 *
 * Its own module so the gate's reads (the workspace, the post, the owner's
 * plan) are tested apart from the quota's transaction.
 */

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The post's approval is a yes. Every other state (none, pending, changes requested) is not. */
export function isApproved(post: Json | undefined): boolean {
  return isObject(post?.approval) && post.approval.state === 'approved';
}

export interface ApprovalHoldInput {
  /** Omitted for a post being created. */
  postId?: string;
  workspaceId: string;
  ownerId: string;
  /** Fields the caller is writing alongside the commit (a new post's whole document). */
  fields: Json;
}

/**
 * Null when the send may go ahead; otherwise the stored post (`{}` for a new
 * one), read once so the hold can cancel its task.
 *
 * Cheapest read first: the workspace setting. When it is off, neither the
 * post nor the plan is read.
 */
export async function approvalHold(input: ApprovalHoldInput): Promise<{ stored: Json } | null> {
  const { postId, workspaceId, ownerId, fields } = input;
  if (isApproved(fields)) return null;
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const settings = isObject(snap.data()?.settings) ? (snap.data()!.settings as Json) : {};
  if (settings.requireApproval !== true) return null;

  const stored: Json = postId ? ((await getAdminDb().collection('posts').doc(postId).get()).data() ?? {}) : {};
  if (isApproved(stored)) return null;

  const owner = snap.data()?.ownerId;
  if (!(await hasFeature(typeof owner === 'string' && owner ? owner : ownerId, 'approvals'))) return null;
  return { stored };
}

export interface HoldForApprovalInput {
  postId?: string;
  workspaceId: string;
  ownerId: string;
  /** Who sent it: written as `approval.requestedBy`. */
  requestedBy: string;
  deliverAt: Date;
  publishNow: boolean;
  fields: Json;
  stored: Json;
}

/**
 * Write the held send: `pending_approval`, the intent, the time it asked for
 * as `scheduledFor` (so the calendar shows it where it would go), and no Cloud
 * Task. The task is cancelled first, as `unschedulePostById` does, so a
 * scheduled post sent again for approval cannot publish at its old time.
 */
export async function holdForApproval(input: HoldForApprovalInput): Promise<{ postId: string }> {
  const { postId, workspaceId, ownerId, requestedBy, deliverAt, publishNow, fields, stored } = input;
  const db = getAdminDb();

  const existingTask = typeof stored.cloudTaskName === 'string' && stored.cloudTaskName ? stored.cloudTaskName : null;
  if (existingTask) await CloudTasksService.cancelScheduledPost(existingTask);

  const intent: ApprovalIntent = publishNow ? { kind: 'now' } : { kind: 'at', at: deliverAt.toISOString() };
  const approval: PostApproval = { state: 'pending', requestedAt: new Date(), requestedBy, intent };
  const held = {
    ...fields,
    status: 'pending_approval',
    scheduledFor: deliverAt,
    workspaceId,
    ownerId,
    approval,
    updatedAt: new Date(),
  };

  let id: string;
  if (postId) {
    // `update`, not a merging `set`: the approval replaces any earlier one
    // whole (a merge would keep the last reviewer's note and decision).
    await db.collection('posts').doc(postId).update({
      ...held,
      ...(existingTask ? { cloudTaskName: FieldValue.delete() } : {}),
    });
    id = postId;
  } else {
    const ref = db.collection('posts').doc();
    await ref.set(held);
    id = ref.id;
  }

  await captureServer(ownerId, EVENTS.POST_APPROVAL_REQUESTED, {
    post_id: id,
    workspace_id: workspaceId,
    platform: (fields.platform ?? stored.platform ?? null) as string | null,
    intent: intent.kind,
    campaign_id: (fields.campaignId ?? stored.campaignId ?? null) as string | null,
    scheduled_for: deliverAt.toISOString(),
  });

  // The workspace's clients hear about it, at most hourly per link. Never
  // throws: the hold above is done whatever the email does.
  await notifyClientsOfPendingPosts(workspaceId);
  // And the workspace's Slack, with Approve / Request changes. Never throws;
  // a campaign held on five accounts becomes one message (`slack/deliver.ts`).
  await queueSlack('approvals', workspaceId, { postIds: [id] });

  return { postId: id };
}
