import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { resolveMediaKind } from '@/lib/media/media-display';
import type { ResolvedClientLink } from './client-links';

/**
 * What the public client page (`(public)/client/[token]`) shows, read through
 * the Admin SDK: the workspace's identity, its posts held for approval, the
 * ones decided in the last two weeks, and which networks are connected.
 *
 * A server-only read, like `FacebookDataDeletionService`: the client has no
 * Firebase session, and `client_links`, `posts` and `social_accounts` are
 * never readable from the browser. Only what the page draws leaves here; no
 * token, owner id or account credential is in the result.
 */

/** Decided posts stay on the page this long, so the client sees what became of them. */
export const DECIDED_WINDOW_DAYS = 14;
const MAX_POSTS = 50;

type Json = Record<string, unknown>;

export type ClientPostState = 'pending' | 'approved' | 'changes_requested';

export interface ClientReviewPost {
  id: string;
  platform: string | null;
  accountName: string | null;
  accountHandle: string | null;
  profileImageUrl: string | null;
  text: string;
  media: Array<{ url: string; kind: 'image' | 'video' | 'other' }>;
  /** When it goes out (or was asked to), ISO. Null with `publishNow`. */
  goesOutAt: string | null;
  /** It was sent to publish at once: it goes out the moment it is approved. */
  publishNow: boolean;
  state: ClientPostState;
  decidedAt: string | null;
  note: string | null;
}

export interface ClientReview {
  workspace: { name: string; logoUrl: string | null; timezone: string | null };
  sharedBy: string;
  clientName: string;
  expiresAt: string;
  scopes: ResolvedClientLink['scopes'];
  posts: ClientReviewPost[];
  /** Platforms with at least one live account. */
  connected: string[];
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

function mediaOf(content: Json | undefined): ClientReviewPost['media'] {
  const urls = Array.isArray(content?.mediaUrls) ? (content.mediaUrls as unknown[]) : [];
  return urls
    .filter((u): u is string => typeof u === 'string' && u.length > 0)
    .slice(0, 4)
    .map((url) => {
      const kind = resolveMediaKind({ url });
      return { url, kind: kind === 'image' || kind === 'video' ? kind : 'other' };
    });
}

/** One post as the page draws it, or null when it is not one the client should see. */
export function toClientPost(id: string, post: Json, accounts: Map<string, Json>): ClientReviewPost | null {
  if (post.deletedAt) return null;
  const approval = isObject(post.approval) ? post.approval : null;
  if (!approval) return null;
  const pending = post.status === 'pending_approval';
  const state: ClientPostState = pending
    ? 'pending'
    : approval.state === 'approved'
      ? 'approved'
      : approval.state === 'changes_requested'
        ? 'changes_requested'
        : 'pending';
  // A post that left `pending_approval` without a decision (withdrawn back to
  // a draft by its author) is not the client's to see.
  if (!pending && state === 'pending') return null;

  const intent = isObject(approval.intent) ? approval.intent : null;
  const publishNow = intent?.kind === 'now';
  const goesOut = intent?.kind === 'at' ? toDate(intent.at) : toDate(post.scheduledFor);
  const account = typeof post.accountId === 'string' ? accounts.get(post.accountId) : undefined;
  const content = isObject(post.content) ? post.content : undefined;

  return {
    id,
    platform: typeof post.platform === 'string' ? post.platform : (typeof account?.platform === 'string' ? account.platform : null),
    accountName: typeof account?.accountName === 'string' ? account.accountName : null,
    accountHandle: typeof account?.accountHandle === 'string' ? account.accountHandle : null,
    profileImageUrl: typeof account?.profileImageUrl === 'string' ? account.profileImageUrl : null,
    text: typeof content?.text === 'string' ? content.text : '',
    media: mediaOf(content),
    goesOutAt: publishNow || !goesOut ? null : goesOut.toISOString(),
    publishNow: publishNow && pending,
    state,
    decidedAt: pending ? null : (toDate(approval.decidedAt)?.toISOString() ?? null),
    note: state === 'changes_requested' && typeof approval.note === 'string' ? approval.note : null,
  };
}

/** The workspace as the client pages draw it: name, logo, and the zone its posts are scheduled in. */
export function workspaceIdentity(data: unknown): ClientReview['workspace'] {
  const workspace = isObject(data) ? data : {};
  const settings = isObject(workspace.settings) ? workspace.settings : {};
  const schedule = isObject(settings.defaultPostingSchedule) ? settings.defaultPostingSchedule : {};
  return {
    name: typeof workspace.name === 'string' && workspace.name ? workspace.name : 'Antwork',
    logoUrl: typeof workspace.logoUrl === 'string' && workspace.logoUrl ? workspace.logoUrl : null,
    timezone: typeof schedule.timezone === 'string' && schedule.timezone ? schedule.timezone : null,
  };
}

/** Pending first, soonest out first; then decided, latest decision first. */
export function sortClientPosts(posts: ClientReviewPost[]): ClientReviewPost[] {
  const at = (p: ClientReviewPost) => (p.goesOutAt ? Date.parse(p.goesOutAt) : 0);
  return [...posts].sort((a, b) => {
    if ((a.state === 'pending') !== (b.state === 'pending')) return a.state === 'pending' ? -1 : 1;
    if (a.state === 'pending') return at(a) - at(b);
    return Date.parse(b.decidedAt ?? '') - Date.parse(a.decidedAt ?? '');
  });
}

export async function loadClientReview(link: ResolvedClientLink, now = Date.now()): Promise<ClientReview> {
  const db = getAdminDb();
  const posts = db.collection('posts');
  const cutoff = new Date(now - DECIDED_WINDOW_DAYS * 86_400_000);

  const [workspaceSnap, pendingSnap, decidedSnap, accountsSnap] = await Promise.all([
    db.collection('workspaces').doc(link.workspaceId).get(),
    link.scopes.includes('review')
      ? posts.where('workspaceId', '==', link.workspaceId).where('status', '==', 'pending_approval').limit(MAX_POSTS).get()
      : null,
    link.scopes.includes('review')
      ? posts
          .where('workspaceId', '==', link.workspaceId)
          .where('approval.decidedAt', '>=', cutoff)
          .orderBy('approval.decidedAt', 'desc')
          .limit(MAX_POSTS)
          .get()
      : null,
    db.collection('social_accounts').where('workspaceId', '==', link.workspaceId).where('isActive', '==', true).get(),
  ]);

  const accounts = new Map<string, Json>(accountsSnap.docs.map((d) => [d.id, d.data() as Json]));
  const byId = new Map<string, ClientReviewPost>();
  for (const doc of [...(pendingSnap?.docs ?? []), ...(decidedSnap?.docs ?? [])]) {
    const post = toClientPost(doc.id, doc.data() as Json, accounts);
    if (post) byId.set(doc.id, post);
  }

  let sharedBy = '';
  try {
    const creator = await getAdminAuth().getUser(link.createdBy);
    sharedBy = creator.displayName || creator.email || '';
  } catch {
    // error-reporting: log-only — a creator who left Auth only loses the
    // "shared by" name; the page words itself without one.
    sharedBy = '';
  }

  const connected = new Set<string>();
  for (const account of accounts.values()) {
    if (typeof account.platform === 'string') connected.add(account.platform);
  }

  return {
    workspace: workspaceIdentity(workspaceSnap.data()),
    sharedBy,
    clientName: link.clientName,
    expiresAt: link.expiresAt.toISOString(),
    scopes: link.scopes,
    posts: sortClientPosts([...byId.values()]),
    connected: [...connected],
  };
}
