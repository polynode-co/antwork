import { getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import { canInWorkspace, workspaceBillingOwner } from '@/lib/workspace-access';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { isClientActor } from '@/lib/client-links/actor';
import type { PostApproval } from '@/types/database';
import { isBeyondOwnerHorizon } from './schedule-horizon';
import { publishPostById, scheduleStoredPost, type SendRefusalKind } from './publish-post';

/**
 * A person's answer to a post held for approval (`approval-gate.ts`): approve
 * it, which replays the send it was held from, or ask for changes, which hands
 * it back to its author as a draft with a note.
 *
 * Two ways in: a workspace member in the app (`via: 'app'`, checked here with
 * `canDecideApproval`), and the client link (`via: 'client_link'`), whose
 * route has already resolved the link's token to this workspace and decides
 * for itself who holds it. Neither MCP nor the API approves: a human approves,
 * not the agent (`capabilities.ts`, `approve_post`).
 */

type Json = Record<string, unknown>;

export type ApprovalVia = 'app' | 'client_link';

/**
 * Who may approve or request changes in this workspace: a member whose role
 * allows `approve_post` (owners and admins on Agency), while the owner's plan
 * has approvals.
 */
export async function canDecideApproval(uid: string, workspaceId: string): Promise<boolean> {
  if (!(await canInWorkspace(uid, workspaceId, 'approve_post'))) return false;
  return hasFeature(await workspaceBillingOwner(workspaceId, uid), 'approvals');
}

export type DecisionRefusal =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  /** The post is not waiting for approval (already decided, withdrawn, sent). */
  | { kind: 'not_pending'; status: unknown }
  /** `at` is in the past or beyond the scheduling window. */
  | { kind: 'invalid_time'; reason: 'past' | 'too_far' }
  /** The replayed send was refused (quota, daily cap, spacing, a platform rule). The post stays pending. */
  | { kind: 'send'; refusal: SendRefusalKind };

export type ApproveOutcome =
  | { ok: true; postId: string; sent: 'scheduled' | 'published_now'; at: Date }
  | { ok: false; refusal: DecisionRefusal };

export type ChangesOutcome = { ok: true; postId: string } | { ok: false; refusal: DecisionRefusal };

export interface DecisionInput {
  postId: string;
  workspaceId: string;
  /** A member's uid, or `client:<linkId>` for a client link. */
  actor: string;
  via: ApprovalVia;
}

/** The post, when it is in this workspace and this actor may decide on it. */
async function loadPending(
  input: DecisionInput,
): Promise<{ ok: true; post: Json } | { ok: false; refusal: DecisionRefusal }> {
  const snap = await getAdminDb().collection('posts').doc(input.postId).get();
  const post = snap.exists ? ((snap.data() ?? {}) as Json) : null;
  if (!post || post.deletedAt || post.workspaceId !== input.workspaceId) return { ok: false, refusal: { kind: 'not_found' } };
  if (input.via === 'app' && !(await canDecideApproval(input.actor, input.workspaceId))) {
    return { ok: false, refusal: { kind: 'forbidden' } };
  }
  if (post.status !== 'pending_approval') return { ok: false, refusal: { kind: 'not_pending', status: post.status } };
  return { ok: true, post };
}

/**
 * Whose person a decision is captured on: the post's author (who sent it for
 * approval), so the "approved" / "changes requested" lifecycle email
 * (`emails/lifecycle/approval-decided.ts`) reaches the person who wrote it.
 * The owner when the author is unknown. One event per decision either way.
 */
export function decisionRecipient(post: Json, approval: PostApproval | null): string {
  const author = approval?.requestedBy;
  if (typeof author === 'string' && author && !isClientActor(author)) return author;
  return String(post.ownerId ?? '');
}

/**
 * What the author's email needs beside the decision: who owns the workspace,
 * and whether the author decided on their own post (an owner approving what
 * they sent themselves gets no email; the workflow filters on it).
 */
function decisionProperties(post: Json, approval: PostApproval | null, actor: string) {
  return {
    owner_id: String(post.ownerId ?? ''),
    decided_by_author: approval?.requestedBy === actor,
  };
}

const asApproval = (value: unknown): PostApproval | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as PostApproval) : null;

/**
 * Approve a held post and send it the way it was asked for.
 *
 * - `at` given: scheduled for then (the reviewer picked a new time).
 * - intent `at` still in the future: scheduled for it, through
 *   `scheduleStoredPost`, the schedule path every surface uses.
 * - intent `now`, or an `at` that has passed while it waited: published now,
 *   through `publishPostById`. The UI offers "publish now or pick a time" for
 *   a past one; with no `at` this is the "now".
 *
 * The approval is written before the send, because `commitPost` reads it to
 * let the post through. If the send is refused (the plan, the daily cap, the
 * spacing guard, a platform rule) the approval goes back to what it was and
 * the refusal is returned: the reviewer sees why, the post stays pending.
 */
export async function approvePost(input: DecisionInput & { at?: Date }): Promise<ApproveOutcome> {
  const loaded = await loadPending(input);
  if (!loaded.ok) return loaded;
  const { post } = loaded;
  const { postId, workspaceId, actor, via } = input;

  const now = new Date();
  if (input.at) {
    if (input.at <= now) return { ok: false, refusal: { kind: 'invalid_time', reason: 'past' } };
    if (await isBeyondOwnerHorizon(input.at, post.ownerId as string | undefined)) return { ok: false, refusal: { kind: 'invalid_time', reason: 'too_far' } };
  }
  const previous = asApproval(post.approval);
  const intent = previous?.intent ?? { kind: 'now' as const };
  const intendedAt = intent.kind === 'at' ? new Date(intent.at) : null;
  const at =
    input.at ??
    (intendedAt &&
    !Number.isNaN(intendedAt.getTime()) &&
    intendedAt > now &&
    !(await isBeyondOwnerHorizon(intendedAt, post.ownerId as string | undefined))
      ? intendedAt
      : null);

  const approval: PostApproval = {
    ...(previous ?? { requestedAt: now, requestedBy: String(post.updatedBy ?? post.ownerId ?? ''), intent }),
    state: 'approved',
    decidedAt: now,
    decidedBy: actor,
    decidedVia: via,
  };
  delete approval.note;
  const ref = getAdminDb().collection('posts').doc(postId);
  await ref.update({ approval, updatedAt: now });

  const send = {
    postId,
    post: { ...post, approval },
    workspaceId,
    surface: via === 'app' ? ('approval_app' as const) : ('approval_client_link' as const),
    actorId: via === 'app' ? actor : undefined,
  };
  let outcome;
  try {
    outcome = at
      ? await scheduleStoredPost({ ...send, at })
      : await publishPostById(send);
  } catch (error) {
    // error-reporting: log-only — rethrown to the caller's own reporting once
    // the approval is put back, so the post does not read approved and unsent.
    await ref.update({ approval: previous ?? approval, updatedAt: new Date() });
    throw error;
  }
  if (!outcome.ok) {
    await ref.update({ approval: previous ?? approval, updatedAt: new Date() });
    return { ok: false, refusal: { kind: 'send', refusal: outcome.refusal } };
  }

  await captureServer(decisionRecipient(post, previous), EVENTS.POST_APPROVED, {
    ...decisionProperties(post, previous, actor),
    post_id: postId,
    workspace_id: workspaceId,
    platform: (post.platform as string | undefined) ?? null,
    via,
    sent: at ? 'scheduled' : 'published_now',
    rescheduled: Boolean(input.at),
    goes_out_at: (at ?? outcome.at).toISOString(),
  });

  return { ok: true, postId, sent: at ? 'scheduled' : 'published_now', at: at ?? outcome.at };
}

/**
 * Hand a held post back to its author: `draft`, with the reviewer's note on
 * `approval`. Nothing was queued while it waited, so there is no task to
 * cancel. Sending it again asks for a new approval.
 */
export async function requestChanges(input: DecisionInput & { note?: string }): Promise<ChangesOutcome> {
  const loaded = await loadPending(input);
  if (!loaded.ok) return loaded;
  const { post } = loaded;
  const { postId, workspaceId, actor, via } = input;
  const now = new Date();
  const previous = asApproval(post.approval);
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 2000) : '';

  const approval: PostApproval = {
    ...(previous ?? { requestedAt: now, requestedBy: String(post.updatedBy ?? post.ownerId ?? ''), intent: { kind: 'now' } }),
    state: 'changes_requested',
    decidedAt: now,
    decidedBy: actor,
    decidedVia: via,
    ...(note ? { note } : {}),
  };
  if (!note) delete approval.note;
  await getAdminDb().collection('posts').doc(postId).update({ status: 'draft', approval, updatedAt: now });

  await captureServer(decisionRecipient(post, previous), EVENTS.POST_CHANGES_REQUESTED, {
    ...decisionProperties(post, previous, actor),
    post_id: postId,
    workspace_id: workspaceId,
    platform: (post.platform as string | undefined) ?? null,
    via,
    has_note: Boolean(note),
    // Quoted by the author's "changes requested" email (`approval-decided.ts`).
    note: note ? note.slice(0, 500) : null,
  });

  return { ok: true, postId };
}
