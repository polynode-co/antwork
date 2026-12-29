import { Timestamp } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { EmailService } from '@/services/email-service';
import { youtubePageEnabled } from '@/lib/youtube-uploads/switch';
import { youtubeApprovalUrl } from './approval-url';

/**
 * "N YouTube videos ready to approve", to the workspace's owner, when a
 * YouTube post is held for their consent (`holdForYouTubeConsent`): a
 * routine's, a repeat's, or one the publish check stopped.
 *
 * At most once an hour per workspace (`NOTIFY_INTERVAL_MS`), claimed in a
 * transaction on the workspace (`youtubeConsentNotifiedAt`) before the send,
 * so a routine holding five videos sends one email listing all of them.
 *
 * Best effort: the hold is written already and an email that did not go is a
 * log line (AGENTS.md, error tiers). The owner still sees the posts waiting in
 * Antwork, and their AI is told on its next call.
 */

export const NOTIFY_INTERVAL_MS = 60 * 60_000;
const FIELD = 'youtubeConsentNotifiedAt';
const MAX_POSTS = 25;

async function claimSlot(workspaceId: string, now: number): Promise<boolean> {
  const db = getAdminDb();
  const ref = db.collection('workspaces').doc(workspaceId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const last = snap.get(FIELD) as Timestamp | undefined;
    if (last && typeof last.toMillis === 'function' && now - last.toMillis() < NOTIFY_INTERVAL_MS) return false;
    tx.update(ref, { [FIELD]: Timestamp.fromMillis(now) });
    return true;
  });
}

/** The YouTube posts in this workspace waiting for their owner's consent. */
export async function pendingYouTubeConsentPosts(workspaceId: string): Promise<{ id: string; data: Record<string, unknown> }[]> {
  const snap = await getAdminDb()
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'pending_approval')
    .limit(MAX_POSTS * 4)
    .get();
  return snap.docs
    .map((d) => ({ id: d.id, data: (d.data() ?? {}) as Record<string, unknown> }))
    .filter(({ data }) => {
      const approval = data.approval as { kind?: unknown } | undefined;
      return approval?.kind === 'youtube_consent' && !data.deletedAt;
    })
    .slice(0, MAX_POSTS);
}

function titleOf(post: Record<string, unknown>): string {
  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  const meta = (post.platformMetadata as Record<string, Record<string, unknown>> | undefined)?.[accountId];
  const title = typeof meta?.title === 'string' ? meta.title : '';
  const text = typeof (post.content as { text?: unknown } | undefined)?.text === 'string' ? ((post.content as { text: string }).text) : '';
  return (title || text).slice(0, 100);
}

async function localeOf(userId: string): Promise<'en' | 'es'> {
  return (await getAdminDb().collection('users').doc(userId).get()).data()?.preferredLocale === 'es' ? 'es' : 'en';
}

export async function notifyYouTubeConsentPending(workspaceId: string, now = Date.now()): Promise<boolean> {
  try {
    const posts = await pendingYouTubeConsentPosts(workspaceId);
    if (posts.length === 0) return false;
    if (!(await claimSlot(workspaceId, now))) return false;
    const workspace = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).data() ?? {};
    const ownerId = typeof workspace.ownerId === 'string' ? workspace.ownerId : '';
    if (!ownerId) return false;
    const owner = await getAdminAuth().getUser(ownerId);
    if (!owner.email) return false;
    await EmailService.sendYouTubeConsentRequest(owner.email, {
      workspaceName: typeof workspace.name === 'string' && workspace.name ? workspace.name : 'Antwork',
      posts: posts.map(({ id, data }) => ({ title: titleOf(data), approveUrl: youtubeApprovalUrl(workspaceId, [id]) })),
      batchUrl: youtubeApprovalUrl(workspaceId, posts.map((p) => p.id)),
      ...(youtubePageEnabled() ? { oneByOne: true, locale: await localeOf(ownerId) } : { locale: 'en' as const }),
    });
    await captureServer(ownerId, EVENTS.YOUTUBE_CONSENT_EMAIL_SENT, { workspace_id: workspaceId, posts_count: posts.length });
    return true;
  } catch (error) {
    // error-reporting: log-only — best effort beside a hold that already
    // succeeded; the owner still sees the posts waiting in Antwork.
    console.error('[youtube-consent] approval email not sent', { workspaceId, error });
    return false;
  }
}
