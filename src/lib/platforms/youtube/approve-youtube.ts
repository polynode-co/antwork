import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace } from '@/lib/workspace-access';
import { publishPostById, scheduleStoredPost, type SendRefusalKind } from '@/lib/posts/publish-post';
import { isBeyondOwnerHorizon } from '@/lib/posts/schedule-horizon';
import { loadChannel, mayApprove, reviewWorkspace } from '@/lib/youtube-uploads/approver';
import { youtubePageEnabled } from '@/lib/youtube-uploads/switch';
import { isYouTubePost, youtubeConsentSummary, type YouTubeConsentSummary } from './consent';

/**
 * Approve in Antwork: the channel owner's yes to YouTube uploads, from
 * Antwork's YouTube approval page (`youtube-approval/page.tsx`, the email's
 * and the AI's `approveUrl`). The tap is the consent, recorded with source
 * `app`, and the post goes out the way it was asked for: a held post at the
 * time it asked for (or now when that passed), a draft or a scheduled post at
 * its own time when it is still ahead, else now.
 *
 * Any member who may send posts in the workspace decides, on any plan (with the
 * YouTube page on, its owner or whoever connected the channel): this
 * is not the Agency approval (`approve-post.ts`), which stays with its
 * reviewers. A workspace that also requires Agency approval holds the send
 * for its reviewer after this yes.
 */

type Json = Record<string, unknown>;

/** The posts the page shows and approves at once. */
export const MAX_APPROVE_POSTS = 25;

const SENDABLE = new Set(['draft', 'scheduled', 'pending_approval']);

export type YouTubeApprovalRow =
  | { postId: string; ok: true; summary: YouTubeConsentSummary; status: string }
  | { postId: string; ok: false; reason: 'not_found' | 'not_youtube' | 'not_sendable'; status?: unknown };

async function loadPost(postId: string, workspaceId: string): Promise<Json | null> {
  const snap = await getAdminDb().collection('posts').doc(postId).get();
  const post = snap.exists ? ((snap.data() ?? {}) as Json) : null;
  if (!post || post.deletedAt || post.workspaceId !== workspaceId) return null;
  return post;
}

function intendedAt(post: Json): Date | null {
  const approval = post.approval as { intent?: { kind?: string; at?: string } } | undefined;
  if (post.status === 'pending_approval' && approval?.intent) {
    return approval.intent.kind === 'at' && approval.intent.at ? new Date(approval.intent.at) : null;
  }
  const raw = post.scheduledFor as { toDate?: () => Date } | Date | string | undefined;
  const date = typeof raw === 'object' && raw && 'toDate' in raw && raw.toDate ? raw.toDate() : raw ? new Date(raw as string) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** What the page shows: each post's summary, or why it cannot be approved here. */
export async function youtubeApprovalRows(uid: string, workspaceId: string, postIds: string[]): Promise<YouTubeApprovalRow[] | null> {
  if (!(await canInWorkspace(uid, workspaceId, 'send_post'))) return null;
  return Promise.all(
    postIds.slice(0, MAX_APPROVE_POSTS).map(async (postId): Promise<YouTubeApprovalRow> => {
      const post = await loadPost(postId, workspaceId);
      if (!post) return { postId, ok: false, reason: 'not_found' };
      if (!isYouTubePost(post)) return { postId, ok: false, reason: 'not_youtube' };
      if (!SENDABLE.has(String(post.status))) return { postId, ok: false, reason: 'not_sendable', status: post.status };
      const at = intendedAt(post);
      const summary = await youtubeConsentSummary(postId, post, workspaceId, at && at > new Date() ? at : null);
      return { postId, ok: true, summary, status: String(post.status) };
    }),
  );
}

export type YouTubeApproveResult =
  | { postId: string; ok: true; sent: 'scheduled' | 'published_now' | 'pending_approval'; at: string }
  | { postId: string; ok: false; reason: 'not_found' | 'not_youtube' | 'not_sendable' | 'not_allowed' | 'send'; refusal?: SendRefusalKind };

/** With the YouTube page on, the yes is the owner's, or the person's who connected the channel, here as there. */
async function ownsApproval(uid: string, workspaceId: string, accountId: string): Promise<boolean> {
  const [workspace, channel] = await Promise.all([reviewWorkspace(uid, workspaceId), accountId ? loadChannel(workspaceId, accountId) : null]);
  return workspace !== null && mayApprove(uid, workspace, channel ?? undefined);
}

/** Approve each post and send it; one refused post does not stop the rest. Null: not allowed in this workspace. */
export async function approveYouTubePosts(uid: string, workspaceId: string, postIds: string[]): Promise<YouTubeApproveResult[] | null> {
  if (!(await canInWorkspace(uid, workspaceId, 'send_post'))) return null;
  const perVideo = youtubePageEnabled();
  // One approval per video: the page no longer offers more at once.
  if (perVideo && postIds.length > 1) return postIds.map((postId) => ({ postId, ok: false, reason: 'not_allowed' }));
  const results: YouTubeApproveResult[] = [];
  const batchSize = Math.min(postIds.length, MAX_APPROVE_POSTS);
  for (const postId of postIds.slice(0, MAX_APPROVE_POSTS)) {
    const post = await loadPost(postId, workspaceId);
    if (!post) {
      results.push({ postId, ok: false, reason: 'not_found' });
      continue;
    }
    if (!isYouTubePost(post)) {
      results.push({ postId, ok: false, reason: 'not_youtube' });
      continue;
    }
    if (!SENDABLE.has(String(post.status))) {
      results.push({ postId, ok: false, reason: 'not_sendable' });
      continue;
    }
    if (perVideo && !(await ownsApproval(uid, workspaceId, String(post.accountId ?? '')))) {
      results.push({ postId, ok: false, reason: 'not_allowed' });
      continue;
    }
    const wanted = intendedAt(post);
    const at =
      wanted && wanted > new Date() && !(await isBeyondOwnerHorizon(wanted, post.ownerId as string | undefined)) ? wanted : null;
    const send = {
      postId,
      post,
      workspaceId,
      surface: 'approval_app' as const,
      actorId: uid,
      youtube: { consent: { source: 'app' as const, userId: uid, batchSize } },
    };
    const outcome = at ? await scheduleStoredPost({ ...send, at }) : await publishPostById(send);
    if (!outcome.ok) {
      results.push({ postId, ok: false, reason: 'send', refusal: outcome.refusal });
      continue;
    }
    // The YouTube hold is answered; an Agency hold written by this send stays.
    const kind = (post.approval as { kind?: unknown } | undefined)?.kind;
    if (kind === 'youtube_consent' && !outcome.pendingApproval) {
      await getAdminDb().collection('posts').doc(postId).update({ approval: FieldValue.delete() });
    }
    results.push({
      postId,
      ok: true,
      sent: outcome.pendingApproval ? 'pending_approval' : at ? 'scheduled' : 'published_now',
      at: outcome.at.toISOString(),
    });
  }
  return results;
}
