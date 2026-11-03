import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { belongsTo } from '@/lib/api-v1/workspace';

/**
 * One page of an owner's posts, filtered only in ways a Firestore index can
 * answer.
 *
 * The rule from `GET /api/v1/posts` stands: filtering in memory over a page
 * gives short pages, and a caller paging on `nextCursor` cannot tell a short
 * page from the end. So every combination below is one indexed query (see
 * `firestore.indexes.json`), and a combination no index answers is refused
 * with `invalid_filter` rather than served badly.
 *
 * | filters                                   | order                | index |
 * |-------------------------------------------|----------------------|-------|
 * | none, `status`                            | `createdAt` desc     | (ownerId, [status], createdAt desc) |
 * | `workspaceId` [+ `status`] [+ `from`/`to`] | `scheduledFor` desc  | (workspaceId, scheduledFor desc) / (status, workspaceId, scheduledFor desc) |
 * | `accountId` + `status` [+ `from`/`to`]     | `scheduledFor` desc  | (accountId, status, workspaceId, scheduledFor desc) |
 * | `campaignId` [+ anything]                 | `createdAt` desc     | equality on campaignId, then in memory |
 * | `updatedSince` + `status` [+ `workspaceId`] | `updatedAt` desc   | (ownerId, status, updatedAt desc) / (workspaceId, status, updatedAt desc) |
 *
 * A campaign is the one place memory is allowed: it is a bounded handful of
 * posts (one per target, at most `CAMPAIGN_READ_CAP`), so every post of it is
 * read and the page is cut after filtering, which is not a short page.
 *
 * Ownership is never left to the filter: the owner-wide queries carry
 * `ownerId`, and a workspace or account filter is checked against the owner
 * before it is used. A campaign's posts are read by id and kept only when they
 * are the owner's, so a guessed campaign id returns nothing.
 *
 * `from` / `to` are on `scheduledFor` (the calendar's date), and need a
 * workspace or account, which is where the calendar lives.
 *
 * `updatedSince` is the change feed a polling trigger (n8n, Zapier) needs:
 * "posts that became `published` (or `failed`) since my last poll". Every
 * status change writes `updatedAt`, and the metrics refresh does not, so a
 * published post reappears only when someone edits it. It needs `status`,
 * because a feed of every edit to every draft is not what a trigger wants and
 * would need an index per combination; it does not combine with an account,
 * a campaign or a date range.
 */

export interface ListPostsFilters {
  status?: string;
  workspaceId?: string;
  accountId?: string;
  campaignId?: string;
  from?: Date;
  to?: Date;
  updatedSince?: Date;
}

export interface ListPostsInput {
  ownerId: string;
  filters: ListPostsFilters;
  limit: number;
  cursor?: string | null;
}

export interface ListedPost {
  id: string;
  data: Record<string, unknown>;
}

export type ListPostsResult =
  | { ok: true; posts: ListedPost[]; nextCursor: string | null }
  | {
      ok: false;
      code: 'invalid_filter' | 'invalid_cursor' | 'workspace_not_found' | 'account_not_found';
      message: string;
      param: string;
    };

/** The most posts a campaign read takes. A campaign is one post per target. */
export const CAMPAIGN_READ_CAP = 500;

type OrderField = 'createdAt' | 'scheduledFor' | 'updatedAt';

const notFound = (code: 'workspace_not_found' | 'account_not_found', id: string, param: string): ListPostsResult => ({
  ok: false,
  code,
  message: `No ${code === 'workspace_not_found' ? 'workspace' : 'social account'} \`${id}\` on this account.`,
  param,
});

export async function listPosts(input: ListPostsInput): Promise<ListPostsResult> {
  const { ownerId, filters, limit } = input;
  const db = getAdminDb();

  let cursor: { millis: number; id: string } | null = null;
  if (input.cursor) {
    cursor = decodeListCursor(input.cursor);
    if (!cursor) {
      return {
        ok: false,
        code: 'invalid_cursor',
        message: '`cursor` is not a cursor this API issued. Use the `nextCursor` from the previous page.',
        param: 'cursor',
      };
    }
  }

  if (filters.from && filters.to && filters.from > filters.to) {
    return { ok: false, code: 'invalid_filter', message: '`from` is after `to`.', param: 'from' };
  }

  // A workspace or account named in a filter must be one the caller belongs
  // to, and one that is not answers exactly as one that does not exist.
  if (filters.workspaceId) {
    const ws = await db.collection('workspaces').doc(filters.workspaceId).get();
    const data = ws.exists ? (ws.data() as Record<string, unknown>) : undefined;
    if (!data || !belongsTo(data, ownerId) || data.isActive === false || data.deletedAt) {
      return notFound('workspace_not_found', filters.workspaceId, 'workspaceId');
    }
  }
  let accountWorkspaceId: string | undefined;
  if (filters.accountId) {
    const acc = await db.collection('social_accounts').doc(filters.accountId).get();
    const data = acc.exists ? (acc.data() as Record<string, unknown>) : undefined;
    if (!data || !(await isWorkspaceMember(ownerId, String(data.workspaceId ?? '')))) {
      return notFound('account_not_found', filters.accountId, 'accountId');
    }
    accountWorkspaceId = String(data.workspaceId ?? '');
    if (filters.workspaceId && filters.workspaceId !== accountWorkspaceId) {
      return {
        ok: false,
        code: 'invalid_filter',
        message: `Account \`${filters.accountId}\` is not in workspace \`${filters.workspaceId}\`.`,
        param: 'accountId',
      };
    }
  }

  if (filters.updatedSince) {
    const clash = filters.accountId ? 'accountId' : filters.campaignId ? 'campaignId' : filters.from ? 'from' : filters.to ? 'to' : null;
    if (clash) {
      return {
        ok: false,
        code: 'invalid_filter',
        message: `\`updatedSince\` does not combine with \`${clash}\`: it filters by \`status\` and optionally \`workspaceId\`.`,
        param: clash,
      };
    }
    if (!filters.status) {
      return {
        ok: false,
        code: 'invalid_filter',
        message: '`updatedSince` needs `status` as well, e.g. `status=published` for posts that went out since then.',
        param: 'status',
      };
    }
  }

  if (filters.campaignId) return listCampaign(ownerId, filters, limit, cursor);

  const ranged = !!(filters.from || filters.to);
  let query: FirebaseFirestore.Query;
  let order: OrderField;

  if (filters.updatedSince) {
    query = db.collection('posts').where('status', '==', filters.status);
    query = filters.workspaceId
      ? query.where('workspaceId', '==', filters.workspaceId)
      : query.where('ownerId', '==', ownerId);
    order = 'updatedAt';
  } else if (filters.accountId) {
    if (!filters.status) {
      return {
        ok: false,
        code: 'invalid_filter',
        message: '`accountId` needs `status` as well: an account\'s posts are listed one status at a time.',
        param: 'status',
      };
    }
    query = db
      .collection('posts')
      .where('accountId', '==', filters.accountId)
      .where('status', '==', filters.status)
      .where('workspaceId', '==', accountWorkspaceId);
    order = 'scheduledFor';
  } else if (filters.workspaceId) {
    query = db.collection('posts');
    if (filters.status) query = query.where('status', '==', filters.status);
    query = query.where('workspaceId', '==', filters.workspaceId);
    order = 'scheduledFor';
  } else {
    if (ranged) {
      return {
        ok: false,
        code: 'invalid_filter',
        message: '`from` and `to` need `workspaceId` or `accountId`: the date range is a workspace calendar.',
        param: filters.from ? 'from' : 'to',
      };
    }
    // Unfiltered: every post billed to the caller, which is every post in the
    // workspaces they own, members' included. A member who owns none names the
    // workspace with `workspaceId`.
    query = db.collection('posts').where('ownerId', '==', ownerId);
    if (filters.status) query = query.where('status', '==', filters.status);
    order = 'createdAt';
  }

  // A range on the order field, always. It is what `from`/`to` mean, and with
  // neither it is `> epoch`: Firestore orders by TYPE before value and a range
  // matches only its own type, so a post whose date is not a Timestamp cannot
  // sort ahead of every real one and poison the cursor (see the prd note in
  // `GET /api/v1/posts`).
  const lowerBound = filters.updatedSince ?? filters.from;
  query = lowerBound
    ? query.where(order, '>=', Timestamp.fromDate(lowerBound))
    : query.where(order, '>', Timestamp.fromMillis(0));
  if (filters.to) query = query.where(order, '<=', Timestamp.fromDate(filters.to));

  // Both orderBy constraints explicit, because the cursor carries two values.
  // `desc` on both matches the implicit `__name__` direction of the indexes.
  query = query.orderBy(order, 'desc').orderBy(FieldPath.documentId(), 'desc');
  if (cursor) query = query.startAfter(Timestamp.fromMillis(cursor.millis), cursor.id);

  // One extra row, to know whether there is a next page without a count.
  const snap = await query.limit(limit + 1).get();
  const rows = snap.docs.slice(0, limit);
  const last = rows[rows.length - 1];

  return {
    ok: true,
    // Soft-deleted posts survive for analytics and are not the caller's.
    posts: rows.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> })).filter((r) => !r.data.deletedAt),
    nextCursor: snap.docs.length > limit && last ? encodeListCursor(millisOf(last.get(order)), last.id) : null,
  };
}

async function listCampaign(
  ownerId: string,
  filters: ListPostsFilters,
  limit: number,
  cursor: { millis: number; id: string } | null,
): Promise<ListPostsResult> {
  const snap = await getAdminDb()
    .collection('posts')
    .where('campaignId', '==', filters.campaignId)
    .limit(CAMPAIGN_READ_CAP)
    .get();

  const inRange = (data: Record<string, unknown>) => {
    if (!filters.from && !filters.to) return true;
    const at = millisOf(data.scheduledFor);
    return (!filters.from || at >= filters.from.getTime()) && (!filters.to || at <= filters.to.getTime());
  };

  // A campaign lives in one workspace, so this is one membership read.
  const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
  const workspaceIds = [...new Set(rows.map((r) => String(r.data.workspaceId ?? '')))];
  const mine = new Set<string>();
  for (const wid of workspaceIds) if (await isWorkspaceMember(ownerId, wid)) mine.add(wid);

  const all = rows
    .filter((r) => mine.has(String(r.data.workspaceId ?? '')) && !r.data.deletedAt)
    .filter((r) => !filters.status || r.data.status === filters.status)
    .filter((r) => !filters.workspaceId || r.data.workspaceId === filters.workspaceId)
    .filter((r) => !filters.accountId || r.data.accountId === filters.accountId)
    .filter((r) => inRange(r.data))
    .map((r) => ({ ...r, at: millisOf(r.data.createdAt) }))
    // Newest first, ties by id descending: the same order the indexed lists use.
    .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

  const start = cursor ? all.findIndex((r) => r.at < cursor.millis || (r.at === cursor.millis && r.id < cursor.id)) : 0;
  const rest = start < 0 ? [] : all.slice(start);
  const page = rest.slice(0, limit);
  const last = page[page.length - 1];
  return {
    ok: true,
    posts: page.map(({ id, data }) => ({ id, data })),
    nextCursor: rest.length > limit && last ? encodeListCursor(last.at, last.id) : null,
  };
}

function millisOf(value: unknown): number {
  const v = value as { toMillis?: () => number } | undefined;
  return typeof v?.toMillis === 'function' ? v.toMillis() : 0;
}

/**
 * Opaque, and it has to carry the document id as well as the timestamp: posts
 * of a fan-out are written in one loop, so two sharing a millisecond is the
 * normal case. Same `millis:id` format `GET /api/v1/posts` always issued, so a
 * cursor from before this module still pages.
 */
export function encodeListCursor(millis: number, id: string): string {
  return Buffer.from(`${millis}:${id}`).toString('base64url');
}

export function decodeListCursor(cursor: string): { millis: number; id: string } | null {
  try {
    const [millis, id] = Buffer.from(cursor, 'base64url').toString('utf8').split(':');
    const parsed = Number(millis);
    if (!id || !Number.isFinite(parsed)) return null;
    return { millis: parsed, id };
  } catch {
    // error-reporting: log-only — a malformed cursor is the caller's, answered with a 400.
    return null;
  }
}
