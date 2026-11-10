import { canInWorkspace } from '@/lib/workspace-access';
import { loadOwnPost, sendStoredPost } from '@/lib/api-v1/send';
import { resolveNextSlot } from '@/lib/posts/next-slot';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const MAX_BACKLOG_BATCH = 25;

export type BacklogScheduleResult =
  | { postId: string; ok: true; at: string; pendingApproval?: boolean }
  | { postId: string; ok: false; code: string; message: string };

/**
 * "Schedule into free slots" on the Posts page's Ideas & drafts tab: each
 * draft, in the order given (oldest first on the page), goes to its account's
 * next free posting slot, the same `resolveNextSlot` MCP `schedule_post` and
 * `POST /api/v1/posts/{id}/schedule` use for `next_slot` (with the fallback to
 * the workspace's preferred times), then through `sendStoredPost`'s guards.
 *
 * One at a time on purpose: a draft scheduled here holds its slot before the
 * next one looks, so two drafts on one account land in two slots. A draft the
 * guards refuse (TikTok choices, media missing, a daily cap) is answered with
 * its code and the rest go on.
 */
export async function scheduleBacklog(
  userId: string,
  workspaceId: string,
  postIds: unknown,
): Promise<{ ok: true; results: BacklogScheduleResult[] } | { ok: false; code: string; message: string; status: number }> {
  if (!(await canInWorkspace(userId, workspaceId, 'send_post'))) {
    return { ok: false, code: 'role_forbidden', message: 'Your role in this workspace cannot send posts.', status: 403 };
  }
  const ids = Array.isArray(postIds)
    ? Array.from(new Set(postIds.filter((id): id is string => typeof id === 'string' && id.length > 0)))
    : [];
  if (ids.length === 0) return { ok: false, code: 'invalid_body', message: '`postIds` is required.', status: 400 };
  if (ids.length > MAX_BACKLOG_BATCH) {
    return { ok: false, code: 'too_many_posts', message: `Up to ${MAX_BACKLOG_BATCH} drafts at a time.`, status: 400 };
  }

  const results: BacklogScheduleResult[] = [];
  for (const postId of ids) {
    const snap = await loadOwnPost(postId, userId);
    const data = snap?.data() as Record<string, unknown> | undefined;
    if (!snap || !data || data.workspaceId !== workspaceId) {
      results.push({ postId, ok: false, code: 'post_not_found', message: 'This post is not in the workspace any more.' });
      continue;
    }
    if (data.status !== 'draft') {
      results.push({ postId, ok: false, code: 'not_a_draft', message: 'Only drafts are scheduled from here.' });
      continue;
    }
    const next = await resolveNextSlot({
      workspaceId,
      accountId: typeof data.accountId === 'string' ? data.accountId : undefined,
      platform: typeof data.platform === 'string' ? data.platform : undefined,
      postId,
      fallback: true,
    });
    if (!next.ok) {
      // error-reporting: log-only — no slot set or none free: the user's settings, answered with a code.
      results.push({ postId, ok: false, code: next.code, message: next.message });
      continue;
    }
    const sent = await sendStoredPost(snap, { kind: 'schedule', at: next.at, actorId: userId });
    if (!sent.ok) {
      // error-reporting: log-only — a product refusal (TikTok choices, media, cap), answered with its code.
      results.push({ postId, ok: false, code: sent.refusal.code, message: sent.refusal.message });
      continue;
    }
    results.push({
      postId,
      ok: true,
      at: next.at.toISOString(),
      ...(sent.pendingApproval ? { pendingApproval: true } : {}),
    });
  }

  await captureServer(userId, EVENTS.BACKLOG_SCHEDULED, {
    workspace_id: workspaceId,
    requested: ids.length,
    scheduled: results.filter((r) => r.ok).length,
  });
  return { ok: true, results };
}
