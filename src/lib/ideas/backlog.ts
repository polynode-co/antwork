import { canInWorkspace } from '@/lib/workspace-access';
import { loadOwnPost, sendStoredPost } from '@/lib/api-v1/send';
import { resolveNextSlot } from '@/lib/posts/next-slot';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { storedTikTokChoice } from '@/lib/platforms/tiktok/dispatch-settings';
import { detectMediaTypeFromUrl } from '@/lib/media/media-types';
import { tiktokConfigToInput, tiktokMediaKind } from '@/lib/platforms/tiktok/post-settings';
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info';

export const MAX_BACKLOG_BATCH = 25;

type Json = Record<string, unknown>;
const isPlainObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The batch's TikTok answers, keyed by TikTok account id: what the person
 * chose in the bar's TikTok panel, one panel per account (#3053). The web twin
 * of the one `tiktok_settings` a chat or the API sends for a batch (#3052).
 *
 * An entry counts only with `userConsented: true`, which the browser sends
 * once the person pressed Schedule under the consent copy. Nothing here is
 * defaulted: an account with no entry, or an entry without the consent, sends
 * no settings, and its drafts are refused with `tiktok_choices_needed` as
 * before.
 */
export function parseBacklogTikTokSettings(
  raw: unknown,
): { ok: true; byAccount: Map<string, Json> } | { ok: false; message: string } {
  const byAccount = new Map<string, Json>();
  if (raw === undefined || raw === null) return { ok: true, byAccount };
  if (!isPlainObject(raw)) {
    return { ok: false, message: '`tiktokSettings` must be an object keyed by TikTok account id.' };
  }
  for (const [accountId, entry] of Object.entries(raw)) {
    if (!isPlainObject(entry)) {
      return { ok: false, message: '`tiktokSettings` must hold one settings object per TikTok account id.' };
    }
    if (entry.userConsented !== true) continue;
    // The composer's shape, as the panel edits it, in the shape a send checks.
    byAccount.set(accountId, { ...tiktokConfigToInput(entry as TikTokPostConfig, { mediaKind: 'video' }), userConsented: true });
  }
  return { ok: true, byAccount };
}

/**
 * The batch answer that applies to this draft: its own account's, and only
 * when the draft holds no TikTok settings of its own. A draft whose settings
 * were chosen in the composer keeps them.
 */
export function backlogTikTokSettingsFor(post: Json, byAccount: Map<string, Json>): Json | undefined {
  if (String(post.platform ?? '').toLowerCase() !== 'tiktok') return undefined;
  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  if (!accountId || storedTikTokChoice(post)) return undefined;
  const answer = byAccount.get(accountId);
  const urls = (post.content as { mediaUrls?: unknown } | undefined)?.mediaUrls;
  const types = Array.isArray(urls) ? urls.map((u) => detectMediaTypeFromUrl(String(u))) : [];
  if (!answer || tiktokMediaKind(types) === 'video') return answer;
  // One panel answers for the account's videos and photo posts alike, and TikTok has no Duet or Stitch on photos.
  const { allowDuet: _duet, allowStitch: _stitch, ...photoAnswer } = answer;
  return photoAnswer;
}

export type BacklogScheduleResult =
  | { postId: string; ok: true; at: string; pendingApproval?: boolean }
  | { postId: string; ok: false; code: string; message: string };

/**
 * "Schedule into free slots" on the Posts page's Drafts tab: each
 * draft, in the order given (oldest first on the page), goes to its account's
 * next free posting slot, the same `resolveNextSlot` MCP `schedule_post` and
 * `POST /api/v1/posts/{id}/schedule` use for `next_slot` (with the fallback to
 * the workspace's preferred times), then through `sendStoredPost`'s guards.
 *
 * One at a time on purpose: a draft scheduled here holds its slot before the
 * next one looks, so two drafts on one account land in two slots. A draft the
 * guards refuse (TikTok choices, media missing, a daily cap) is answered with
 * its code and the rest go on.
 *
 * `tiktokSettings` is the person's one answer per TikTok account for the
 * batch (`parseBacklogTikTokSettings`). Each TikTok draft without settings of
 * its own is sent with its account's answer, still checked against live
 * creator info by the send and refused alone when it does not fit.
 */
export async function scheduleBacklog(
  userId: string,
  workspaceId: string,
  postIds: unknown,
  tiktokSettings?: unknown,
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
  const tiktok = parseBacklogTikTokSettings(tiktokSettings);
  if (!tiktok.ok) return { ok: false, code: 'invalid_body', message: tiktok.message, status: 400 };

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
    const answer = backlogTikTokSettingsFor(data, tiktok.byAccount);
    const sent = await sendStoredPost(snap, {
      kind: 'schedule',
      at: next.at,
      actorId: userId,
      ...(answer ? { tiktokSettings: answer } : {}),
    });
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
