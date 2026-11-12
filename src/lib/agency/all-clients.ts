import { getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import { roleIn, type WorkspaceRole } from '@/lib/workspace-roles';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { CLIENT_LINKS, isLiveLink, type ClientLinkRecord } from '@/lib/client-links/client-links';
import type { AgencyClient, AgencyOverview, AgencyPost, AgencyTab } from './types';

/**
 * The all-clients view (Agency, `/workspace/[id]/agency`): every workspace
 * the viewer runs on an Agency plan, side by side, and one queue of their
 * posts.
 *
 * Read cost is the point of how this is shaped. Everything that can be one
 * query per 30 workspaces is (`workspaceId in [...]`, Firestore's cap on
 * `in`): accounts, held posts, the tab counts (aggregates, one read per
 * thousand matches), client links and the queue itself. The one per-workspace
 * read is each client's next post, `limit(1)`: no batched query can return
 * "the first per workspace".
 */

/** Firestore's ceiling on the values of one `in` filter. */
export const IN_CHUNK = 30;
/** Rows per queue tab. */
export const POSTS_PER_TAB = 50;
/** Held posts read for the per-client counts. Past it, a count reads "500". */
export const PENDING_CAP = 500;
/** Characters of a post's text the queue shows; the row truncates it anyway. */
const TEXT_PREVIEW = 160;

export const AGENCY_TABS: readonly AgencyTab[] = ['pending_approval', 'scheduled', 'failed', 'published'];

export function isAgencyTab(value: unknown): value is AgencyTab {
  return typeof value === 'string' && (AGENCY_TABS as readonly string[]).includes(value);
}

export function chunk<T>(items: readonly T[], size = IN_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface AgencyWorkspace {
  id: string;
  name: string;
  logoUrl: string | null;
  ownerId: string;
  role: WorkspaceRole;
}

export type AgencyAccess =
  | { ok: true; workspaces: AgencyWorkspace[] }
  /**
   * `upgrade`: the viewer owns a workspace but no plan with the view (they
   * can buy it). `not_found`: they only edit other people's workspaces, or
   * none, so there is nothing of theirs to upgrade.
   */
  | { ok: false; reason: 'upgrade' | 'not_found' };

/**
 * Which workspaces the viewer sees here: those they own or administer whose
 * owner has the Agency `allClients` feature. One query for their workspaces,
 * then one user read per distinct owner (usually just themselves).
 */
export async function agencyAccess(uid: string): Promise<AgencyAccess> {
  const snap = await getAdminDb().collection('workspaces').where('members', 'array-contains', uid).get();
  const runnable: AgencyWorkspace[] = [];
  for (const doc of snap.docs) {
    const data = doc.data() as Record<string, unknown>;
    const role = roleIn(data, uid);
    if (role !== 'owner' && role !== 'admin') continue;
    runnable.push({
      id: doc.id,
      name: typeof data.name === 'string' && data.name ? data.name : doc.id,
      logoUrl: typeof data.logoUrl === 'string' && data.logoUrl ? data.logoUrl : null,
      ownerId: String(data.ownerId ?? ''),
      role,
    });
  }

  const owners = [...new Set(runnable.map((w) => w.ownerId))];
  const allowed = new Set<string>();
  await Promise.all(
    owners.map(async (owner) => {
      if (await hasFeature(owner, 'allClients')) allowed.add(owner);
    })
  );

  const workspaces = runnable
    .filter((w) => allowed.has(w.ownerId))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (workspaces.length > 0) return { ok: true, workspaces };
  return { ok: false, reason: runnable.some((w) => w.role === 'owner') ? 'upgrade' : 'not_found' };
}

/** A Firestore Timestamp, Date or ISO string as ISO, or null. */
export function isoOf(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return isoOf((value as { toDate: () => Date }).toDate());
  }
  return null;
}

interface AccountRow {
  id: string;
  workspaceId: string;
  platform: string;
  name: string;
  handle: string;
  tokenHealthStatus?: string;
}

interface LinkRow {
  workspaceId: string;
  clientName: string;
  createdAtMs: number;
  live: boolean;
}

/**
 * The overview from what was read. Pure, so the counts are tested without
 * Firestore. "To reconnect" is an account that cannot publish
 * (`tokenCanPublish`), the same accounts the sidebar's Connections badge
 * counts as broken.
 */
export function buildOverview(input: {
  workspaces: AgencyWorkspace[];
  accounts: AccountRow[];
  pendingWorkspaceIds: string[];
  nextAt: Record<string, string | null>;
  links: LinkRow[];
  counts: { scheduled: number; failed: number };
}): AgencyOverview {
  const clients: AgencyClient[] = input.workspaces.map((w) => {
    const accounts = input.accounts.filter((a) => a.workspaceId === w.id);
    const link = input.links
      .filter((l) => l.workspaceId === w.id && l.live)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)[0];
    return {
      id: w.id,
      name: w.name,
      logoUrl: w.logoUrl,
      role: w.role,
      accounts: accounts.length,
      platforms: [...new Set(accounts.map((a) => a.platform))],
      toReconnect: accounts.filter((a) => !tokenCanPublish(a.tokenHealthStatus)).length,
      toApprove: input.pendingWorkspaceIds.filter((id) => id === w.id).length,
      nextAt: input.nextAt[w.id] ?? null,
      clientName: link?.clientName ?? null,
    };
  });
  const accounts: AgencyOverview['accounts'] = {};
  for (const a of input.accounts) accounts[a.id] = { platform: a.platform, name: a.name, handle: a.handle };
  return {
    clients,
    totals: { clients: clients.length, accounts: input.accounts.length },
    counts: {
      pending_approval: input.pendingWorkspaceIds.length,
      scheduled: input.counts.scheduled,
      failed: input.counts.failed,
    },
    accounts,
  };
}

/** Everything the page's header, tiles and tab counts need, for the workspaces `agencyAccess` allowed. */
export async function agencyOverview(workspaces: AgencyWorkspace[], now = new Date()): Promise<AgencyOverview> {
  const db = getAdminDb();
  const ids = workspaces.map((w) => w.id);
  const posts = db.collection('posts');

  const perChunk = await Promise.all(
    chunk(ids).map(async (part) => {
      const [accounts, pending, scheduled, failed, links] = await Promise.all([
        // Equality-only (`in` counts as one), so single-field indexes serve it.
        db.collection('social_accounts').where('workspaceId', 'in', part).where('isActive', '==', true).get(),
        posts.where('workspaceId', 'in', part).where('status', '==', 'pending_approval').limit(PENDING_CAP).get(),
        posts.where('workspaceId', 'in', part).where('status', '==', 'scheduled').count().get(),
        posts.where('workspaceId', 'in', part).where('status', '==', 'failed').count().get(),
        db.collection(CLIENT_LINKS).where('workspaceId', 'in', part).get(),
      ]);
      return { accounts, pending, scheduled, failed, links };
    })
  );

  // The next post per client: one document each, over
  // `posts(workspaceId, status, scheduledFor)`.
  const nextEntries = await Promise.all(
    ids.map(async (id) => {
      const snap = await posts
        .where('workspaceId', '==', id)
        .where('status', '==', 'scheduled')
        .where('scheduledFor', '>=', now)
        .orderBy('scheduledFor', 'asc')
        .limit(1)
        .get();
      return [id, snap.empty ? null : isoOf(snap.docs[0].data().scheduledFor)] as const;
    })
  );

  const nowMs = now.getTime();
  return buildOverview({
    workspaces,
    accounts: perChunk.flatMap(({ accounts }) =>
      accounts.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          workspaceId: String(data.workspaceId ?? ''),
          platform: String(data.platform ?? ''),
          name: String(data.accountName ?? ''),
          handle: String(data.accountHandle ?? ''),
          tokenHealthStatus: typeof data.tokenHealthStatus === 'string' ? data.tokenHealthStatus : undefined,
        };
      })
    ),
    pendingWorkspaceIds: perChunk.flatMap(({ pending }) =>
      pending.docs.filter((d) => !d.data().deletedAt).map((d) => String(d.data().workspaceId ?? ''))
    ),
    nextAt: Object.fromEntries(nextEntries),
    links: perChunk.flatMap(({ links }) =>
      links.docs.map((d) => {
        const data = d.data() as Partial<ClientLinkRecord>;
        return {
          workspaceId: String(data.workspaceId ?? ''),
          clientName: String(data.clientName ?? ''),
          createdAtMs: data.createdAt?.toMillis?.() ?? 0,
          live: !!data.expiresAt && isLiveLink(data as ClientLinkRecord, nowMs),
        };
      })
    ),
    counts: {
      scheduled: perChunk.reduce((n, { scheduled }) => n + scheduled.data().count, 0),
      failed: perChunk.reduce((n, { failed }) => n + failed.data().count, 0),
    },
  });
}

/**
 * How each tab is ordered, on an index `firestore.indexes.json` holds:
 * held and scheduled posts soonest first (`workspaceId, status, scheduledFor`),
 * failures by when they failed (`workspaceId, status, updatedAt desc`), and
 * published by when they went out (`workspaceId, status, publishedAt desc`).
 */
const TAB_ORDER: Record<AgencyTab, { field: string; direction: 'asc' | 'desc' }> = {
  pending_approval: { field: 'scheduledFor', direction: 'asc' },
  scheduled: { field: 'scheduledFor', direction: 'asc' },
  failed: { field: 'updatedAt', direction: 'desc' },
  published: { field: 'publishedAt', direction: 'desc' },
};

function postRow(id: string, data: Record<string, unknown>): AgencyPost {
  const content = data.content as { text?: unknown } | undefined;
  const text = typeof content?.text === 'string' ? content.text : '';
  const approval = data.approval as Record<string, unknown> | undefined;
  const intent = approval?.intent as Record<string, unknown> | undefined;
  return {
    id,
    workspaceId: String(data.workspaceId ?? ''),
    accountId: typeof data.accountId === 'string' ? data.accountId : null,
    platform: typeof data.platform === 'string' ? data.platform : null,
    text: text.length > TEXT_PREVIEW ? `${text.slice(0, TEXT_PREVIEW)}…` : text,
    status: String(data.status ?? '') as AgencyPost['status'],
    scheduledFor: isoOf(data.scheduledFor),
    publishedAt: isoOf(data.publishedAt),
    updatedAt: isoOf(data.updatedAt),
    errorMessage: typeof data.errorMessage === 'string' ? data.errorMessage : null,
    approval: approval
      ? {
          state: String(approval.state ?? 'pending') as NonNullable<AgencyPost['approval']>['state'],
          requestedAt: isoOf(approval.requestedAt) ?? '',
          requestedBy: String(approval.requestedBy ?? ''),
          intent:
            intent?.kind === 'at' && isoOf(intent.at)
              ? { kind: 'at', at: isoOf(intent.at) as string }
              : { kind: 'now' },
        }
      : null,
  };
}

/**
 * One tab of the queue, across `workspaceIds` (already checked by the
 * caller): at most `POSTS_PER_TAB` per 30 workspaces read, merged in the
 * tab's order and cut to `POSTS_PER_TAB`.
 */
export async function agencyPosts(workspaceIds: string[], tab: AgencyTab): Promise<AgencyPost[]> {
  const { field, direction } = TAB_ORDER[tab];
  const posts = getAdminDb().collection('posts');
  const parts = await Promise.all(
    chunk(workspaceIds).map((part) =>
      posts.where('workspaceId', 'in', part).where('status', '==', tab).orderBy(field, direction).limit(POSTS_PER_TAB).get()
    )
  );
  const rows = parts
    .flatMap((snap) => snap.docs)
    .filter((d) => !d.data().deletedAt)
    .map((d) => ({ row: postRow(d.id, d.data()), key: isoOf(d.data()[field]) ?? '' }));
  rows.sort((a, b) => (direction === 'asc' ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key)));
  return rows.slice(0, POSTS_PER_TAB).map((r) => r.row);
}
