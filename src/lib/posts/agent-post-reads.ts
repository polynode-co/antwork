import { Timestamp } from 'firebase-admin/firestore';
import { tiktokPostScopeHint } from '@/lib/metrics/tiktok-scope-hint';
import { withTagUrls } from '@/lib/posts/tagged-mentions';
import { getAdminDb } from '@/lib/firebase-admin';
import { pyGet, pythonIsoformat } from '@/lib/mcp/python-format';
import { postMetricCells, type PostMetricCells } from '@/lib/metrics/post-metric-cells';
import { isDocumentId } from '@/lib/firestore-ids';
import { approvalSummary, clientLinkNames } from '@/lib/posts/approval-summary';
import { STALE_DRAFT_DAYS } from '@/lib/home/overview';
import { isMediaRequired, isStoryPublish } from '@/lib/platforms/common/media-specs';
import { firstCommentFor } from '@/lib/platforms/common/first-comment';
import { firstCommentNeedsReconnect } from '@/lib/comments/first-comment';
import { firstCommentCheck } from '@/lib/comments/first-comment-plan';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { isXLongPostHeld, validateTextForPlatform } from '@/lib/platforms/common/text-validations';
import { xTooLongPosts } from '@/lib/support/broken-accounts';
import { foldHashtags } from '@/lib/posts/fold-hashtags';
import type { ScheduledPost } from '@/types/database';
import { liveReadNow, wantsLiveRead } from '@/lib/services/metrics-refresh-service';
import { tiktokSettingsRequired } from '@/lib/posts/post-readiness';
import { onCalendar } from '@/lib/posts/draft-proposal';
import { waitingUntil } from '@/lib/posts/our-side-failure';
import { TIKTOK_SEND_TO_APP } from '@/lib/platforms/tiktok/post-settings';
import { isTikTokProcessing, TIKTOK_PROCESSING_NOTE } from '@/lib/platforms/tiktok/post-url';
import { publishedPostPreview } from '@/lib/media/post-preview';

/**
 * MCP's post reads: `list_posts` (and its calendar) and `get_post`, behind the
 * internal `list-posts` and `post-read` routes.
 *
 * A port of the agent's `get_workspace_posts`, `get_post_by_id`,
 * `summarize_platform_metrics` and `_normalize_platform_status`
 * (`agent-service/app/firestore/posts.py`) and of `_filter_posts` /
 * `_calendar_view` (`server.py`), kept to their exact output: the tool results
 * are what the model reads, and they must not move when the switch flips
 * (`test/fixtures/post-reads-contract.json`). Dates are Python's `isoformat`,
 * and a missing field defaults the way Python's `dict.get` does.
 *
 * Media URLs are returned as stored: the agent makes them fetchable
 * (`ensure_firebase_token`), as that signs with its own identity.
 */

type Doc = Record<string, unknown>;

const isDict = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);

const CORE_METRIC_FIELDS = ['likes', 'comments', 'shares', 'impressions'] as const;
const OPTIONAL_METRIC_FIELDS = [
  'saves',
  'clicks',
  'reach',
  'bookmarks',
  'linkClicks',
  'profileVisits',
  'follows',
  'watchTimeSeconds',
  'quotes',
] as const;
const UNMEASURED_RETRY_PLATFORMS = ['instagram', 'threads'];
const AWAITING_PLATFORM_PERMISSION = 'awaiting_platform_permission';

/** A number as Python's `isinstance(v, (int, float)) and not isinstance(v, bool)` sees one. */
const isNumber = (value: unknown): value is number => typeof value === 'number';

/** Python's `sorted()` of strings: by code point. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Fields the platform has never released for this post, in stored order. Python `never_measured_fields`. */
function neverMeasuredFields(platform: string, pm: Doc): string[] {
  if (!platform || !UNMEASURED_RETRY_PLATFORMS.includes(platform)) return [];
  const metrics = isDict(pm.metrics) ? pm.metrics : {};
  const out: string[] = [];
  const degraded = Array.isArray(pm.degradedFields) ? pm.degradedFields : [];
  for (const field of degraded) {
    if (typeof field !== 'string') continue;
    const value = metrics[field];
    if (value === null || value === undefined || (isNumber(value) && value === 0)) out.push(field);
  }
  return out;
}

/** Python `summarize_platform_metrics`: the post's total and per-platform metrics. */
export function summarizePlatformMetrics(
  platformMetrics: unknown,
  boundPlatform: unknown,
): [Doc | null, Record<string, Doc>] {
  const perPlatform: Record<string, Doc> = {};
  const totals: Record<string, number> = {};
  const unreadable = new Set<string>();
  const unavailable: Record<string, string> = {};
  const bound = typeof boundPlatform === 'string' ? boundPlatform : '';

  for (const [platformName, pm] of Object.entries(isDict(platformMetrics) ? platformMetrics : {})) {
    if (bound && platformName !== bound) continue;
    if (!isDict(pm) || !Object.keys(pm).length) continue;
    const m = pm.metrics;
    if (!isDict(m) || !Object.keys(m).length) continue;

    const withheld = new Set(neverMeasuredFields(platformName, pm));
    const flat: Doc = {};
    for (const field of [...CORE_METRIC_FIELDS, ...OPTIONAL_METRIC_FIELDS]) {
      let value: number | null = isNumber(m[field]) ? (m[field] as number) : null;
      if (withheld.has(field)) value = null;
      const core = (CORE_METRIC_FIELDS as readonly string[]).includes(field);
      if (core || value !== null) flat[field] = value;
      if (core && value !== null) totals[field] = (totals[field] || 0) + value;
    }

    const degraded = (Array.isArray(pm.degradedFields) ? pm.degradedFields : []).filter(
      (f): f is string => typeof f === 'string' && !withheld.has(f),
    );
    if (degraded.length) {
      flat.unreadableFields = degraded;
      degraded.forEach((f) => unreadable.add(f));
    }
    if (withheld.size) {
      const reasons = Object.fromEntries([...withheld].sort(byCodePoint).map((f) => [f, AWAITING_PLATFORM_PERMISSION]));
      flat.unavailableFields = reasons;
      Object.assign(unavailable, reasons);
    }
    if (pm.fetchedAt !== null && pm.fetchedAt !== undefined) flat.fetchedAt = pythonIsoformat(pm.fetchedAt);
    perPlatform[platformName] = flat;
  }

  if (!Object.keys(perPlatform).length) return [null, perPlatform];

  const summary: Doc = Object.fromEntries(CORE_METRIC_FIELDS.map((f) => [f, f in totals ? totals[f] : null]));
  if (unreadable.size) summary.unreadableFields = [...unreadable].sort(byCodePoint);
  if (Object.keys(unavailable).length) {
    summary.unavailableFields = Object.fromEntries(
      Object.entries(unavailable).sort(([a], [b]) => byCodePoint(a, b)),
    );
  }
  return [summary, perPlatform];
}

/** Python `_normalize_platform_status`. */
function normalizePlatformStatus(raw: unknown): Doc {
  if (!isDict(raw) || !Object.keys(raw).length) return {};
  const out: Doc = {};
  for (const [platform, entry] of Object.entries(raw)) {
    if (isDict(entry)) {
      const normalized: Doc = {};
      if (entry.status) normalized.status = entry.status;
      for (const k of ['postId', 'publishedUrl', 'errorMessage', 'actionableAdvice']) {
        if (entry[k]) normalized[k] = entry[k];
      }
      out[platform] = normalized;
    } else {
      out[platform] = { status: pyStr(entry) };
    }
  }
  return out;
}

/** Python's `str()` for the values a legacy `platformStatus` holds. */
function pyStr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  return String(value);
}

/** `data.get("content") or {}`. */
const contentOf = (data: Doc): Doc => (isDict(data.content) ? data.content : {});
/** An empty plain object: a falsy dict to Python. A Timestamp or any class instance is truthy. */
const isEmptyDict = (value: unknown): boolean =>
  isDict(value) && Object.getPrototypeOf(value) === Object.prototype && !Object.keys(value).length;
/** Python truthiness for the values a post document holds. */
const truthy = (value: unknown): boolean =>
  !(value === null || value === undefined || value === false || value === 0 || value === '' ||
    (Array.isArray(value) && !value.length) || isEmptyDict(value));
const orEmptyList = (value: unknown): unknown => (truthy(value) ? value : []);
const orEmptyDict = (value: unknown): unknown => (truthy(value) ? value : {});

/**
 * `approval` on a post that went through approval (`approval-summary.ts`),
 * absent on every other: a client's note on a handed-back draft is what the
 * AI acts on. Not part of the Python port.
 */
function withApproval(post: Doc, data: Doc, names: Map<string, string>): Doc {
  const approval = approvalSummary(data.approval, names, pythonIsoformat);
  return withSentToApp(approval ? { ...post, approval } : post, data);
}

/**
 * A TikTok video sent to the creator's TikTok app (`waiting_in_app`): when,
 * and what the person still has to do, so an AI never reports it as posted.
 * A published TikTok video TikTok is still reviewing (`isTikTokProcessing`):
 * `processingOnTikTok` and why it has no link yet. Absent on every other post.
 * Not part of the Python port.
 */
function withSentToApp(post: Doc, data: Doc): Doc {
  if (data.status === 'published' && isTikTokProcessing(isDict(data.platformStatus) ? data.platformStatus.tiktok : null)) {
    // Published with no link yet: TikTok is still reviewing it. Said so an AI
    // neither calls it a broken publish nor sends it again.
    return { ...post, processingOnTikTok: true, nextStep: TIKTOK_PROCESSING_NOTE };
  }
  if (data.status !== 'waiting_in_app') return post;
  return {
    ...post,
    sentToAppAt: pythonIsoformat(data.sentToAppAt),
    nextStep: `Not published: ${TIKTOK_SEND_TO_APP.nextStep} Tell the user this; do not publish it again.`,
  };
}

/** One post as `get_post_by_id` returns it, media unsigned. Null for a missing or deleted post. */
export function agentPost(id: string, data: Doc | null | undefined, names: Map<string, string> = new Map()): Doc | null {
  if (!data || truthy(data.deletedAt)) return null;
  const content = contentOf(data);
  const [metrics, perPlatform] = summarizePlatformMetrics(orEmptyDict(data.platformMetrics), data.platform);
  return withApproval({
    id,
    workspaceId: pyGet(data, 'workspaceId', ''),
    text: pyGet(content, 'text', ''),
    accountId: data.accountId ?? null,
    platform: pyGet(data, 'platform', ''),
    campaignId: data.campaignId ?? null,
    status: pyGet(data, 'status', ''),
    scheduledFor: pythonIsoformat(data.scheduledFor),
    goal: pyGet(data, 'goal', ''),
    hashtags: pyGet(content, 'hashtags', []),
    userTags: withTagUrls(content.userTags),
    mediaUrls: orEmptyList(content.mediaUrls),
    metrics,
    platformMetrics: perPlatform,
    metricsUpdatedAt: pythonIsoformat(data.metricsUpdatedAt),
    publishedAt: pythonIsoformat(data.publishedAt),
    platformStatus: normalizePlatformStatus(orEmptyDict(data.platformStatus)),
    platformMetadata: orEmptyDict(data.platformMetadata),
    createdAt: pythonIsoformat(data.createdAt),
    updatedAt: pythonIsoformat(data.updatedAt),
  }, data, names);
}

/** One row of `get_workspace_posts`, media unsigned. */
function agentListedPost(id: string, data: Doc, names: Map<string, string>): Doc {
  const content = contentOf(data);
  const [metrics] = summarizePlatformMetrics(orEmptyDict(data.platformMetrics), data.platform);
  const platform = pyGet(data, 'platform', '');
  const status = isDict(data.platformStatus) ? data.platformStatus[platform as string] : undefined;
  let publishedUrl: unknown = null;
  if (isDict(status) && status.status === 'success' && typeof status.publishedUrl === 'string' && status.publishedUrl) {
    publishedUrl = status.publishedUrl;
  }
  return withApproval({
    id,
    workspaceId: pyGet(data, 'workspaceId', ''),
    text: pyGet(content, 'text', ''),
    accountId: data.accountId ?? null,
    platform,
    campaignId: data.campaignId ?? null,
    status: pyGet(data, 'status', ''),
    scheduledFor: pythonIsoformat(data.scheduledFor),
    publishedUrl,
    goal: pyGet(data, 'goal', ''),
    hashtags: pyGet(content, 'hashtags', []),
    mediaUrls: orEmptyList(content.mediaUrls),
    metrics,
  }, data, names);
}

/** `scheduledFor` as epoch seconds, else 0: Python `_sort_key`. */
function sortKey(data: Doc): number {
  const v = data.scheduledFor as { toMillis?: () => number } | undefined;
  return typeof v?.toMillis === 'function' ? v.toMillis() / 1000 : 0;
}

const scheduledOf = (p: Doc) => (typeof p.scheduledFor === 'string' ? p.scheduledFor : '');

/**
 * A workspace's posts as `get_workspace_posts` reads them: newest
 * `scheduledFor` first from Firestore (or a campaign's posts, sorted here),
 * then scheduled soonest first, drafts, published, failed, the rest.
 */
export async function listWorkspacePostsForAgent(input: {
  workspaceId: string;
  limit: number;
  status?: string | null;
  campaignId?: string | null;
  /** Only what the calendar draws: a draft only with a tentative date (`onCalendar`). */
  calendarOnly?: boolean;
}): Promise<Doc[]> {
  const db = getAdminDb();
  let docs: Array<{ id: string; data: Doc }>;
  if (input.campaignId) {
    let query = db.collection('posts').where('campaignId', '==', input.campaignId) as FirebaseFirestore.Query;
    if (input.status) query = query.where('status', '==', input.status);
    docs = (await query.get()).docs
      .map((d) => ({ id: d.id, data: (d.data() ?? {}) as Doc }))
      .filter((d) => d.data.workspaceId === input.workspaceId);
    // Python's sort(reverse=True) is stable: ties keep their read order.
    docs = docs
      .map((d, i) => ({ d, i, k: sortKey(d.data) }))
      .sort((a, b) => b.k - a.k || a.i - b.i)
      .map(({ d }) => d)
      .slice(0, input.limit);
  } else {
    let query = db.collection('posts').where('workspaceId', '==', input.workspaceId) as FirebaseFirestore.Query;
    if (input.status) query = query.where('status', '==', input.status);
    const snap = await query.orderBy('scheduledFor', 'desc').limit(input.limit).get();
    docs = snap.docs.map((d) => ({ id: d.id, data: (d.data() ?? {}) as Doc }));
  }

  const live = docs.filter((d) => !truthy(d.data.deletedAt) && (!input.calendarOnly || onCalendarDoc(d.data)));
  const names = await clientLinkNames(live.map((d) => d.data));
  return byStatusGroup(live.map((d) => agentListedPost(d.id, d.data, names)));
}

/** A stored date (Firestore timestamp or legacy ISO string) as a Date, else null. */
function dateOf(value: unknown): Date | null {
  const v = value as { toDate?: () => Date } | null | undefined;
  if (typeof v?.toDate === 'function') return v.toDate();
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** `onCalendar` on a stored post: the web calendar's rule, so the AI's calendar matches it. */
function onCalendarDoc(data: Doc): boolean {
  return onCalendar({
    status: typeof data.status === 'string' ? data.status : '',
    scheduledFor: dateOf(data.scheduledFor),
    createdAt: dateOf(data.createdAt),
  });
}

/** Scheduled soonest first, then drafts, published and failed newest first, then the rest. */
function byStatusGroup(posts: Doc[]): Doc[] {
  const groups: Record<string, Doc[]> = { scheduled: [], draft: [], published: [], failed: [] };
  const other: Doc[] = [];
  for (const p of posts) {
    const s = typeof p.status === 'string' ? p.status : '';
    (Object.prototype.hasOwnProperty.call(groups, s) ? groups[s] : other).push(p);
  }
  const asc = (list: Doc[]) => list.sort((a, b) => byCodePoint(scheduledOf(a), scheduledOf(b)));
  const desc = (list: Doc[]) => list.sort((a, b) => byCodePoint(scheduledOf(b), scheduledOf(a)));
  asc(groups.scheduled);
  desc(groups.draft);
  desc(groups.published);
  desc(groups.failed);
  desc(other);
  return [...groups.scheduled, ...groups.draft, ...groups.published, ...groups.failed, ...other];
}

/**
 * `list_posts(cursor=)`: an opaque cursor naming the last post a page took.
 * Firestore resumes after that document's own `scheduledFor` and id, so a
 * legacy string-dated post (which the list still shows, after every
 * timestamp) pages like any other; `GET /api/v1/posts`' `millis:id` cursor
 * cannot carry one.
 */
const encodeAgentListCursor = (postId: string) => Buffer.from(`p:${postId}`).toString('base64url');

function decodeAgentListCursor(cursor: string): string | null {
  const raw = Buffer.from(cursor, 'base64url').toString('utf8');
  const id = raw.startsWith('p:') ? raw.slice(2) : '';
  return isDocumentId(id) ? id : null;
}

/** Posts a filtered page reads per Firestore query while it looks for matches. */
const FILTERED_SCAN = 200;
/**
 * The most posts one page reads looking for matches. A keyword that matches
 * nothing in a large workspace stops here, and the answer says the rest is
 * unsearched (`searchIncomplete`) instead of claiming more matches.
 */
const MAX_SCAN = 1000;

/**
 * One page of a workspace's posts, newest `scheduledFor` first (soonest first
 * with `status: 'scheduled'`), resuming after `cursor`. A page reads posts in
 * Firestore order, a batch at a time, until it has found one more match than
 * `limit` (so `hasMore` means a further match exists, not just further rows:
 * 2026-11, `list_posts(query=)` said hasMore with nothing more), the
 * workspace runs out, or it has read `MAX_SCAN`. Shown in `byStatusGroup`
 * order. Stopping at `MAX_SCAN` with the page short is the one case
 * `nextCursor` means "not searched yet" rather than "more matches", and it
 * comes with `searchIncomplete: true`. Null when the cursor names no post of
 * this workspace.
 */
async function pageWorkspacePosts(input: {
  workspaceId: string;
  limit: number;
  status?: string | null;
  cursor?: string | null;
  filters: { query?: string | null; platform?: string | null; dateFrom?: string | null; dateTo?: string | null };
}): Promise<{ posts: Doc[]; nextCursor: string | null; searchIncomplete?: true } | null> {
  const db = getAdminDb();
  let query = db.collection('posts').where('workspaceId', '==', input.workspaceId) as FirebaseFirestore.Query;
  if (input.status) query = query.where('status', '==', input.status);
  // Scheduled posts page soonest first: with more than one page of them, the
  // first page is what goes out next, not the furthest-out ones (index
  // `(workspaceId, status, scheduledFor asc)` already serves the attention view).
  query = query.orderBy('scheduledFor', input.status === 'scheduled' ? 'asc' : 'desc');
  if (input.cursor) {
    const id = decodeAgentListCursor(input.cursor);
    const after = id ? await db.collection('posts').doc(id).get() : null;
    if (!after?.exists || (after.data() ?? {}).workspaceId !== input.workspaceId) return null;
    query = query.startAfter(after);
  }
  const f = input.filters;
  const filtered = Boolean(f.query || f.platform || f.dateFrom || f.dateTo);
  // Unfiltered, one extra row says whether anything follows the page.
  const batch = filtered ? FILTERED_SCAN : input.limit + 1;

  const picked: Array<{ id: string; post: Doc }> = [];
  let scanned = 0;
  let lastScanned: string | null = null;
  let exhausted = false;
  let next = query;
  while (picked.length <= input.limit && !exhausted && scanned < MAX_SCAN) {
    const want = Math.min(batch, MAX_SCAN - scanned);
    const snap = await next.limit(want).get();
    if (snap.docs.length < want) exhausted = true;
    if (!snap.docs.length) break;
    const docs = snap.docs.map((d) => ({ id: d.id, data: (d.data() ?? {}) as Doc }));
    const names = await clientLinkNames(docs.filter((d) => !truthy(d.data.deletedAt)).map((d) => d.data));
    for (const d of docs) {
      scanned++;
      lastScanned = d.id;
      if (truthy(d.data.deletedAt)) continue;
      const post = agentListedPost(d.id, d.data, names);
      if (!filterPosts([post], f).length) continue;
      picked.push({ id: d.id, post });
      if (picked.length > input.limit) break;
    }
    next = query.startAfter(snap.docs[snap.docs.length - 1]);
  }

  const page = picked.slice(0, input.limit);
  const posts = byStatusGroup(page.map((p) => p.post));
  if (picked.length > input.limit) return { posts, nextCursor: encodeAgentListCursor(page[page.length - 1].id) };
  if (exhausted || !lastScanned) return { posts, nextCursor: null };
  // Read MAX_SCAN without filling the page: what follows is unsearched.
  return { posts, nextCursor: encodeAgentListCursor(lastScanned), searchIncomplete: true };
}

/** Python's `str.lower()` for a search: close enough for every script Antwork posts in. */
const lower = (value: unknown) => (typeof value === 'string' ? value : '').toLowerCase();

/** Python `_filter_posts`: the in-memory filters over the Firestore window. */
function filterPosts(
  posts: Doc[],
  f: { query?: string | null; platform?: string | null; dateFrom?: string | null; dateTo?: string | null },
): Doc[] {
  const q = lower(f.query);
  return posts.filter((post) => {
    if (q && !lower(truthy(post.text) ? post.text : '').includes(q)) return false;
    if (f.platform && post.platform !== f.platform) return false;
    const scheduled = post.scheduledFor;
    if (typeof scheduled === 'string') {
      if (f.dateFrom && scheduled < f.dateFrom) return false;
      if (f.dateTo && scheduled > `${f.dateTo}T23:59:59`) return false;
    }
    return true;
  });
}

/** The first `n` characters, counted as Python counts them (code points). */
const head = (text: string, n: number) => Array.from(text).slice(0, n).join('');

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The calendar date of an ISO 8601 string as Python's `datetime.fromisoformat`
 * reads it (`2026-03-24`, `20260324`, with or without a time), or null when
 * Python would raise.
 */
function isoDate(value: string): { y: number; m: number; d: number } | null {
  const match = value.match(
    /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ](\d{2})(?::?(\d{2})(?::?(\d{2})(?:[.,]\d+)?)?)?(?:Z|[+-]\d{2}(?::?\d{2}(?::?\d{2}(?:\.\d+)?)?)?)?)?$/,
  );
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (match[4] !== undefined && Number(match[4]) > 23) return null;
  if (match[5] !== undefined && Number(match[5]) > 59) return null;
  if (match[6] !== undefined && Number(match[6]) > 59) return null;
  return { y, m, d };
}

export type AgentPostList =
  | {
      ok: true;
      kind: 'list';
      posts: Doc[];
      totalCount: number;
      hasMore: boolean;
      nextCursor: string | null;
      query?: string;
      /** The page stopped after MAX_SCAN posts: `nextCursor` resumes an unfinished search, not a known match. */
      searchIncomplete?: true;
      message?: string;
    }
  | { ok: true; kind: 'calendar'; calendar: Record<string, Doc[]>; dateRange: { from: string; to: string }; totalPosts: number }
  | { ok: false; code: 'invalid_date_from' | 'invalid_cursor'; message: string };

/**
 * `list_posts`: the list, or with `groupByDay` the calendar. `limit` is the
 * tool's clamped limit (1-50). A campaign is read whole; anything else is a
 * page (`pageWorkspacePosts`), its `nextCursor` the next one's `cursor`.
 */
export async function agentListPosts(input: {
  workspaceId: string;
  status?: string | null;
  query?: string | null;
  platform?: string | null;
  campaignId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  limit: number;
  groupByDay?: boolean;
  cursor?: string | null;
}): Promise<AgentPostList> {
  if (input.groupByDay) return agentCalendar(input);

  let posts: Doc[];
  let nextCursor: string | null = null;
  let searchIncomplete = false;
  if (input.campaignId) {
    // A campaign is one post per account, read whole: it has no next page.
    const candidates = await listWorkspacePostsForAgent({
      workspaceId: input.workspaceId,
      limit: 200,
      status: input.status,
      campaignId: input.campaignId,
    });
    posts = filterPosts(candidates, input).slice(0, input.limit);
  } else {
    const page = await pageWorkspacePosts({
      workspaceId: input.workspaceId,
      limit: input.limit,
      status: input.status,
      cursor: input.cursor,
      filters: input,
    });
    if (!page) {
      return {
        ok: false,
        code: 'invalid_cursor',
        message: 'cursor is not one list_posts returned for this workspace. Pass the nextCursor of the previous page, or leave it out to start over.',
      };
    }
    ({ posts, nextCursor } = page);
    searchIncomplete = page.searchIncomplete === true;
  }
  return {
    ok: true,
    kind: 'list',
    posts,
    totalCount: posts.length,
    hasMore: nextCursor !== null,
    nextCursor,
    ...(input.query ? { query: input.query } : {}),
    ...(searchIncomplete
      ? {
          searchIncomplete: true as const,
          message: `Searched ${MAX_SCAN} posts without filling the page; older posts are not searched yet. Pass nextCursor to keep searching.`,
        }
      : {}),
  };
}

async function agentCalendar(input: {
  workspaceId: string;
  status?: string | null;
  query?: string | null;
  platform?: string | null;
  campaignId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}): Promise<AgentPostList> {
  let dateFrom = input.dateFrom || '';
  let dateTo = input.dateTo || '';
  if (!dateFrom) {
    const today = new Date(Date.now());
    const weekday = (today.getUTCDay() + 6) % 7;
    dateFrom = ymd(new Date(today.getTime() - weekday * 86_400_000));
    if (!dateTo) dateTo = ymd(new Date(today.getTime() + 30 * 86_400_000));
  }
  if (!dateTo) {
    const from = isoDate(dateFrom);
    if (!from) {
      return { ok: false, code: 'invalid_date_from', message: 'Invalid date_from format. Use ISO 8601, e.g. 2026-03-24.' };
    }
    dateTo = ymd(new Date(Date.UTC(from.y, from.m - 1, from.d + 30)));
  }

  const posts = filterPosts(
    await listWorkspacePostsForAgent({
      workspaceId: input.workspaceId,
      limit: 200,
      status: input.status,
      campaignId: input.campaignId,
      // Drafts with a tentative date are on it, with `status: "draft"`; a
      // draft whose date is only its creation stamp is not.
      calendarOnly: true,
    }),
    { query: input.query, platform: input.platform },
  );

  const calendar: Record<string, Doc[]> = {};
  for (const post of posts) {
    const scheduled = post.scheduledFor;
    if (!truthy(scheduled) || typeof scheduled !== 'string') continue;
    const day = scheduled.slice(0, 10);
    if (day < dateFrom.slice(0, 10) || day > dateTo.slice(0, 10)) continue;
    (calendar[day] ??= []).push({
      postId: post.id,
      text: head(truthy(post.text) ? String(post.text) : '', 100),
      platform: truthy(post.platform) ? post.platform : '',
      status: post.status,
      time: scheduled.length > 11 ? scheduled.slice(11, 16) : '',
    });
  }
  for (const entries of Object.values(calendar)) {
    entries.sort((a, b) => byCodePoint(String(a.time ?? ''), String(b.time ?? '')));
  }
  const sorted = Object.fromEntries(Object.entries(calendar).sort(([a], [b]) => byCodePoint(a, b)));
  return {
    ok: true,
    kind: 'calendar',
    calendar: sorted,
    dateRange: { from: dateFrom, to: dateTo },
    totalPosts: Object.values(sorted).reduce((n, v) => n + v.length, 0),
  };
}

/**
 * `get_post`: the post in this workspace, and for a published one its metric
 * cells (`postMetricCells`, what the `post-metrics` route answers), in one
 * read. `metricCells` is null when they could not be built; the tool then
 * keeps the raw `metrics`, as before. Null for a post that is missing, deleted
 * or in another workspace.
 */
/**
 * A soft-deleted post as `get_post` answers it, so a question about a deletion
 * is not answered "Post not found.". A
 * published post is soft-deleted (`deletePostWithCascade`), so its document
 * keeps `deletedAt` and what the platform-side delete did:
 * `platformDeletedAt.<p>` (done), `platformDeletionError.<p>` (failed), and
 * since 2026-11-09 `platformDeletionQueuedFor` / `platformDeletionUnsupported`
 * (what was asked for). A queued platform with neither outcome yet is
 * `queued`; one never asked for is `not_requested` (still live there).
 */
export function deletedPostTombstone(id: string, data: Doc): Doc {
  const done = isDict(data.platformDeletedAt) ? data.platformDeletedAt : {};
  const failed = isDict(data.platformDeletionError) ? data.platformDeletionError : {};
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const queued = strings(data.platformDeletionQueuedFor);
  const unsupported = strings(data.platformDeletionUnsupported);
  const platform = typeof data.platform === 'string' ? data.platform : '';
  const recorded = 'platformDeletionQueuedFor' in data;
  const platforms = new Set<string>([...Object.keys(done), ...Object.keys(failed), ...queued, ...unsupported]);
  if (platform && recorded) platforms.add(platform);
  const platformDeletion: Doc = {};
  for (const p of platforms) {
    if (p in done) platformDeletion[p] = 'done';
    else if (p in failed) {
      const message = isDict(failed[p]) && typeof failed[p].message === 'string' ? failed[p].message : null;
      platformDeletion[p] = message ? { status: 'failed', message } : 'failed';
    } else if (unsupported.includes(p)) platformDeletion[p] = 'unsupported';
    else if (queued.includes(p)) platformDeletion[p] = 'queued';
    else platformDeletion[p] = 'not_requested';
  }
  return {
    id,
    status: 'deleted',
    deletedAt: pythonIsoformat(data.deletedAt),
    platform: platform || null,
    accountId: data.accountId ?? null,
    platformDeletion,
    message:
      'Deleted from Antwork. `platformDeletion` is the network side: done, queued (still running), failed, ' +
      'unsupported (remove it in the network\'s app) or not_requested (still live there).',
  };
}

export async function agentReadPost(
  workspaceId: string,
  postId: string,
): Promise<{ post: Doc; metricCells: PostMetricCells | null; settingsRequired?: Doc; metricsAccess?: Doc } | { deleted: Doc } | null> {
  if (!isDocumentId(postId)) return null;
  const ref = getAdminDb().collection('posts').doc(postId);
  let snap = await ref.get();
  let data = snap.exists ? ((snap.data() ?? {}) as Doc) : null;
  if (!data || data.workspaceId !== workspaceId) return null;
  // Someone is asking about this post: read it from its network now when its
  // numbers are older than the network's floor (`wantsLiveRead`), rather than
  // answer with what the schedule last saw.
  if (wantsLiveRead(data, Date.now()) && (await liveReadNow(ref))) {
    snap = await ref.get();
    data = (snap.data() ?? data) as Doc;
  }
  if (truthy(data.deletedAt)) return { deleted: deletedPostTombstone(snap.id ?? postId, data) };
  const post = agentPost(snap.id ?? postId, data, await clientLinkNames([data]));
  if (!post) return null;
  // A published post's first library file as a small image an AI can open, and its length.
  Object.assign(post, await publishedPostPreview(workspaceId, data));
  let metricCells: PostMetricCells | null = null;
  if (post.status === 'published') {
    try {
      metricCells = await postMetricCells(postId, data);
    } catch (error) {
      // error-reporting: log-only — best-effort enrichment, as in the tool: the
      // post is the answer, and it keeps its raw metrics.
      console.warn('[agent-post-reads] metric cells unavailable:', error instanceof Error ? error.message : error);
    }
  }
  // A read TikTok post whose cells need `video.list` (token from before
  // 2026-11-04): the reason and the fix in words, not null cells alone (#2702).
  const metricsAccess = metricCells ? tiktokPostScopeHint(metricCells) : null;
  if (metricsAccess) return { post, metricCells, metricsAccess };
  // A TikTok post still to go out with no audience chosen: the choices to ask,
  // as create_post's draft carries them, before a send is refused for them.
  const unsent = !['published', 'publishing', 'processing', 'waiting_in_app'].includes(String(post.status));
  if (unsent && String(post.platform).toLowerCase() === 'tiktok' && typeof data.accountId === 'string') {
    const settingsRequired = await tiktokSettingsRequired(
      {
        id: snap.id ?? postId,
        platform: 'tiktok',
        accountId: data.accountId,
        mediaUrls: Array.isArray(post.mediaUrls) ? (post.mediaUrls as string[]) : [],
        platformMetadata: isDict(data.platformMetadata) ? data.platformMetadata : {},
      },
      { workspaceId, withChoices: true },
    );
    if (settingsRequired) return { post, metricCells, settingsRequired };
  }
  return { post, metricCells };
}

/** How far back the `failed` bucket looks: the window `recentFailures` uses (agent `get_recent_failed_posts`). */
const ATTENTION_FAILURE_WINDOW_MS = 3 * 86_400_000;
/** The most posts listed per bucket; the counts cover the rest. */
export const ATTENTION_MAX_PER_BUCKET = 10;

/**
 * How many scheduled posts on a broken account `willFail` reads to pick the
 * soonest: the query is equality-only (no composite index), so it is sorted
 * here. Past this many the count still covers the rest.
 */
const WILL_FAIL_SCAN = 50;

export interface AttentionView {
  attentionCounts: {
    failed: number;
    willFail: number;
    xTooLong: number;
    firstCommentSkipped: number;
    pendingApproval: number;
    drafts: number;
    upcoming: number;
  };
  failed: Doc[];
  willFail: Doc[];
  xTooLong: Doc[];
  firstCommentSkipped: Doc[];
  pendingApproval: Doc[];
  drafts: Doc[];
  upcoming: Doc[];
}

/**
 * A post's platform. Drafts saved before the post document carried `platform`
 * have only the legacy single-entry `platforms` list, or nothing but the
 * account; the caller fills those from the account (`fillPlatformsFromAccounts`).
 */
function postPlatform(data: Doc): string {
  const own = pyGet(data, 'platform', '');
  if (typeof own === 'string' && own) return own;
  const legacy = data.platforms;
  if (Array.isArray(legacy) && legacy.length === 1 && typeof legacy[0] === 'string') return legacy[0];
  return '';
}

/** One compact row: enough to name the post and decide, `get_post` for the rest. */
function attentionItem(id: string, data: Doc, time: unknown): Doc {
  return {
    id,
    accountId: data.accountId ?? null,
    platform: postPlatform(data),
    status: pyGet(data, 'status', ''),
    time: pythonIsoformat(time),
    text: head(String(pyGet(contentOf(data), 'text', '') || ''), 80),
  };
}

const millisOf = (value: unknown): number | null => {
  const v = value as { toMillis?: () => number } | null | undefined;
  return typeof v?.toMillis === 'function' ? v.toMillis() : null;
};

/**
 * `list_posts(attention=true)`: what in the workspace needs a person, in one
 * call instead of a `list_posts` per status and a `get_post` per row. The
 * MCP twin of Home's "Needs you" (`buildNeeds` in src/lib/home/overview.ts),
 * with its definitions:
 *
 * - `failed`: failed in the last three days, newest first, each with the
 *   platform's `advice` and `autoRetrying` as `recentFailures` carries them;
 * - `willFail`: scheduled on an account that needs reconnecting (expired or
 *   `needs_reconnection`), soonest first, each with its `accountName`: they
 *   fail at their time unless the account is reconnected (#3274, Home's
 *   `willFail` need, `reconnectBlockedPosts`);
 * - `xTooLong`: scheduled X posts over 280 on an account X holds to 280
 *   (`xLongPostRefusedAt`), soonest first, each with its `accountName`,
 *   `characterCount` and `characterLimit`: they fail at their time unless
 *   trimmed or split into a thread (#3492, Home's `xTooLong` need,
 *   `xTooLongPosts`);
 * - `firstCommentSkipped`: scheduled with a first comment on a working
 *   account whose grant lacks the comment permission, soonest first, each
 *   with its `accountName` and `reconnectUrl`: the post goes out, the comment
 *   will be refused unless the account is reconnected (#3402, Home's
 *   `firstCommentSkipped` need, `firstCommentSkippedPosts`). Empty on Free,
 *   where no first comment posts whatever the account;
 * - `pendingApproval`: waiting for a person to approve, last sent first;
 * - `drafts`: every draft, last edited first. `stale` marks one created at
 *   least `STALE_DRAFT_DAYS` ago, or whose proposed time has passed;
 *   `mediaRequired` one on a platform that refuses it without media, with none;
 * - `upcoming`: scheduled from now on, soonest first.
 *
 * Bounded reads: each bucket is one indexed query of at most `perBucket`
 * documents on an existing index (`(workspaceId, status, updatedAt desc)`, or
 * `scheduledFor asc` for `upcoming`) and one count aggregation, which bills a
 * read per 1,000 matches. At most 4 x perBucket + 4 reads, plus for
 * `willFail` one read per broken account and, only when there is one, at
 * most `WILL_FAIL_SCAN` posts and a count, and for `firstCommentSkipped` one
 * read per active account and, only when one lacks the comment permission,
 * at most `WILL_FAIL_SCAN` posts and the owner's plan.
 *
 * `actorId` signs `firstCommentSkipped`'s reconnect links for the person
 * acting (MCP); without it they are the Connections page (the API).
 */
export async function agentAttention(input: {
  workspaceId: string;
  perBucket: number;
  now?: number;
  actorId?: string | null;
}): Promise<AttentionView> {
  const now = input.now ?? Date.now();
  const perBucket = Math.min(Math.max(1, input.perBucket), ATTENTION_MAX_PER_BUCKET);
  const posts = getAdminDb().collection('posts');
  const byStatus = (status: string) =>
    posts.where('workspaceId', '==', input.workspaceId).where('status', '==', status) as FirebaseFirestore.Query;

  const failedQ = byStatus('failed')
    .where('updatedAt', '>=', Timestamp.fromMillis(now - ATTENTION_FAILURE_WINDOW_MS))
    .orderBy('updatedAt', 'desc');
  const pendingQ = byStatus('pending_approval').orderBy('updatedAt', 'desc');
  const draftsQ = byStatus('draft').orderBy('updatedAt', 'desc');
  const upcomingQ = byStatus('scheduled')
    .where('scheduledFor', '>=', Timestamp.fromMillis(now))
    .orderBy('scheduledFor', 'asc');

  // A count drops the ordering where nothing filters on that field, so a post
  // missing it is still counted.
  const bucket = async (query: FirebaseFirestore.Query, counted: FirebaseFirestore.Query = query) => {
    const [snap, count] = await Promise.all([query.limit(perBucket).get(), counted.count().get()]);
    const docs = snap.docs
      .map((d) => ({ id: d.id, data: (d.data() ?? {}) as Doc }))
      .filter((d) => !truthy(d.data.deletedAt));
    return { docs, count: count.data().count };
  };
  const [failed, pending, drafts, upcoming, willFail, commentSkipped, tooLong] = await Promise.all([
    bucket(failedQ),
    bucket(pendingQ, byStatus('pending_approval')),
    bucket(draftsQ, byStatus('draft')),
    bucket(upcomingQ),
    willFailBucket(input.workspaceId, perBucket),
    firstCommentSkippedBucket(input.workspaceId, perBucket, input.actorId ?? null),
    xTooLongBucket(input.workspaceId, perBucket, now),
  ]);

  const failedRows = failed.docs.map(({ id, data }) => {
    const item = attentionItem(id, data, data.updatedAt);
    const platform = item.platform as string;
    const status = isDict(data.platformStatus) ? data.platformStatus[platform] : undefined;
    if (isDict(status) && truthy(status.actionableAdvice)) item.advice = status.actionableAdvice;
    if (truthy(data.ourSideFailure)) item.autoRetrying = true;
    // Not failed: waiting for YouTube's daily upload reset, sent on its own after it.
    const waiting = waitingUntil(data);
    if (waiting) item.waitingUntil = pythonIsoformat(waiting);
    return item;
  });

  const pendingRows = pending.docs.map(({ id, data }) => attentionItem(id, data, data.scheduledFor));
  const upcomingRows = upcoming.docs.map(({ id, data }) => attentionItem(id, data, data.scheduledFor));
  const draftItems = drafts.docs.map(({ id, data }) => ({ data, item: attentionItem(id, data, data.scheduledFor) }));
  const willFailRows = willFail.docs.map(({ id, data }) => {
    const item = attentionItem(id, data, data.scheduledFor);
    const account = willFail.accounts.get(String(data.accountId));
    if (!item.platform && account?.platform) item.platform = account.platform;
    item.accountName = account?.name ?? null;
    return item;
  });
  await fillPlatformsFromAccounts([...failedRows, ...pendingRows, ...upcomingRows, ...draftItems.map((d) => d.item)]);

  const draftRows = draftItems.map(({ data, item }) => {
    const created = millisOf(data.createdAt);
    const proposed = millisOf(data.scheduledFor);
    if ((created !== null && now - created >= STALE_DRAFT_DAYS * 86_400_000) || (proposed !== null && proposed < now)) {
      item.stale = true;
    }
    const platform = item.platform as string;
    const media = contentOf(data).mediaUrls;
    if (platform && isMediaRequired(platform) && !(Array.isArray(media) && media.length)) item.mediaRequired = true;
    return item;
  });

  return {
    attentionCounts: {
      failed: failed.count,
      willFail: willFail.count,
      xTooLong: tooLong.count,
      firstCommentSkipped: commentSkipped.count,
      pendingApproval: pending.count,
      drafts: drafts.count,
      upcoming: upcoming.count,
    },
    failed: failedRows,
    willFail: willFailRows,
    xTooLong: tooLong.rows,
    firstCommentSkipped: commentSkipped.rows,
    pendingApproval: pendingRows,
    drafts: draftRows,
    upcoming: upcomingRows,
  };
}

/** The token states that cannot publish: `brokenAccounts` / `tokenCanPublish` on the web. */
const BROKEN_TOKEN_STATES = ['expired', 'needs_reconnection'];
/** Firestore's cap on an `in` filter's values. */
const IN_LIMIT = 30;

/**
 * `willFail`: the workspace's scheduled posts on an active account that needs
 * reconnecting, soonest first. Both queries are equality-only, served from
 * single-field indexes, so the posts are sorted here from at most
 * `WILL_FAIL_SCAN`; the count covers every one. No broken account, no post read.
 */
async function willFailBucket(
  workspaceId: string,
  perBucket: number,
): Promise<{ docs: Array<{ id: string; data: Doc }>; count: number; accounts: Map<string, { platform: string; name: string }> }> {
  const db = getAdminDb();
  const accountsSnap = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .where('tokenHealthStatus', 'in', BROKEN_TOKEN_STATES)
    .get();
  const accounts = new Map<string, { platform: string; name: string }>();
  for (const d of accountsSnap.docs) {
    const a = (d.data() ?? {}) as Doc;
    const platform = typeof a.platform === 'string' ? a.platform : '';
    const name = String(a.accountName || a.accountHandle || platform);
    accounts.set(d.id, { platform, name });
  }
  if (accounts.size === 0) return { docs: [], count: 0, accounts };

  const query = db
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'scheduled')
    .where('accountId', 'in', [...accounts.keys()].slice(0, IN_LIMIT)) as FirebaseFirestore.Query;
  const [snap, count] = await Promise.all([query.limit(WILL_FAIL_SCAN).get(), query.count().get()]);
  const at = (d: Doc) => millisOf(d.scheduledFor) ?? Number.POSITIVE_INFINITY;
  const docs = snap.docs
    .map((d) => ({ id: d.id, data: (d.data() ?? {}) as Doc }))
    .filter((d) => !truthy(d.data.deletedAt))
    .sort((a, b) => at(a.data) - at(b.data))
    .slice(0, perBucket);
  return { docs, count: count.data().count, accounts };
}

/**
 * `xTooLong`: the workspace's scheduled X posts over 280 on an active,
 * working X account X holds to 280 (`xTooLongPosts`), soonest first. Whether
 * a post is over 280 is its text, which no query can filter on, so the count
 * covers the `WILL_FAIL_SCAN` scheduled posts read. No held account, no post read.
 */
async function xTooLongBucket(
  workspaceId: string,
  perBucket: number,
  now: number,
): Promise<{ rows: Doc[]; count: number }> {
  const db = getAdminDb();
  const accountsSnap = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .where('platform', '==', 'x')
    .get();
  const accounts = new Map<string, Doc>();
  for (const d of accountsSnap.docs) {
    const a = (d.data() ?? {}) as Doc;
    if (tokenCanPublish(a.tokenHealthStatus as string | undefined) && isXLongPostHeld(a.xLongPostRefusedAt, now)) {
      accounts.set(d.id, a);
    }
  }
  if (accounts.size === 0) return { rows: [], count: 0 };

  const snap = await (db
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'scheduled')
    .where('accountId', 'in', [...accounts.keys()].slice(0, IN_LIMIT)) as FirebaseFirestore.Query)
    .limit(WILL_FAIL_SCAN)
    .get();
  const heldAccounts = [...accounts.entries()].map(([id, a]) => ({
    id,
    platform: 'x',
    tokenHealthStatus: a.tokenHealthStatus as string | undefined,
    xLongPostRefusedAt: a.xLongPostRefusedAt,
  }));
  const docs = snap.docs.map((d) => ({ id: d.id, ...((d.data() ?? {}) as Doc) }) as Doc & { id: string });
  const at = (d: Doc) => millisOf(d.scheduledFor) ?? Number.POSITIVE_INFINITY;
  const tooLong = xTooLongPosts(docs as unknown as ScheduledPost[], heldAccounts as Parameters<typeof xTooLongPosts>[1], now)
    .map((p) => p as unknown as Doc & { id: string })
    .sort((a, b) => at(a) - at(b));
  const rows = tooLong.slice(0, perBucket).map((data) => {
    const account = accounts.get(String(data.accountId)) ?? {};
    const item = attentionItem(data.id, data, data.scheduledFor);
    item.platform = 'x';
    item.accountName = String(account.accountName || account.accountHandle || 'X') || null;
    const content = contentOf(data);
    item.characterCount = validateTextForPlatform('x', foldHashtags(String(content.text ?? ''), content.hashtags)).characterCount;
    item.characterLimit = 280;
    return item;
  });
  return { rows, count: tooLong.length };
}

/**
 * `firstCommentSkipped`: the workspace's scheduled posts with a first comment
 * on an active, working account whose grant lacks the comment permission
 * (`firstCommentNeedsReconnect`), soonest first. The same rule as
 * `firstCommentSkippedPosts` on the web: no story, nothing on Free (read
 * through `firstCommentCheck`, which also signs each `reconnectUrl`).
 *
 * Whether a post has a first comment is a key under its account in
 * `platformMetadata`, which no query can filter on, so the count covers the
 * `WILL_FAIL_SCAN` scheduled posts read. No such account, no post read.
 */
async function firstCommentSkippedBucket(
  workspaceId: string,
  perBucket: number,
  actorId: string | null,
): Promise<{ rows: Doc[]; count: number }> {
  const db = getAdminDb();
  const accountsSnap = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();
  const accounts = new Map<string, Doc>();
  for (const d of accountsSnap.docs) {
    const a = (d.data() ?? {}) as Doc;
    const platform = typeof a.platform === 'string' ? a.platform : '';
    if (!platform || !tokenCanPublish(a.tokenHealthStatus as string | undefined)) continue;
    if (firstCommentNeedsReconnect(platform, a as Parameters<typeof firstCommentNeedsReconnect>[1])) accounts.set(d.id, a);
  }
  if (accounts.size === 0) return { rows: [], count: 0 };

  const snap = await (db
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'scheduled')
    .where('accountId', 'in', [...accounts.keys()].slice(0, IN_LIMIT)) as FirebaseFirestore.Query)
    .limit(WILL_FAIL_SCAN)
    .get();
  const check = firstCommentCheck(workspaceId, { actorId });
  const at = (d: Doc) => millisOf(d.scheduledFor) ?? Number.POSITIVE_INFINITY;
  const candidates = snap.docs
    .map((d) => ({ id: d.id, data: (d.data() ?? {}) as Doc }))
    .filter(({ data }) => {
      const accountId = String(data.accountId);
      const account = accounts.get(accountId);
      if (truthy(data.deletedAt) || !account || !firstCommentFor(data.platformMetadata, accountId)) return false;
      const settings = isDict(data.platformMetadata) ? data.platformMetadata[accountId] : undefined;
      return !isStoryPublish(String(account.platform), isDict(settings) ? settings.publishType : undefined);
    })
    .sort((a, b) => at(a.data) - at(b.data));
  if (candidates.length === 0) return { rows: [], count: 0 };

  // On Free the check answers the plan note instead: no reconnect helps there.
  const notices = await Promise.all(
    candidates.slice(0, perBucket).map(({ data }) =>
      check(data.platformMetadata, String(data.accountId), accounts.get(String(data.accountId))),
    ),
  );
  if (!notices.some((n) => n && 'reconnectUrl' in n)) return { rows: [], count: 0 };
  const rows = candidates.slice(0, perBucket).map(({ id, data }, i) => {
    const account = accounts.get(String(data.accountId)) ?? {};
    const item = attentionItem(id, data, data.scheduledFor);
    if (!item.platform && typeof account.platform === 'string') item.platform = account.platform;
    item.accountName = String(account.accountName || account.accountHandle || account.platform || '') || null;
    const notice = notices[i];
    if (notice && 'reconnectUrl' in notice) item.reconnectUrl = notice.reconnectUrl;
    return item;
  });
  return { rows, count: candidates.length };
}

/**
 * Rows still without a platform take their account's, in one batched read of
 * at most the distinct accounts on the page (a few documents). A missing or
 * unreadable account leaves the row as it was.
 */
async function fillPlatformsFromAccounts(rows: Doc[]): Promise<void> {
  const missing = rows.filter((r) => !r.platform && typeof r.accountId === 'string' && r.accountId);
  if (!missing.length) return;
  const ids = [...new Set(missing.map((r) => r.accountId as string))];
  try {
    const db = getAdminDb();
    const snaps = await db.getAll(...ids.map((id) => db.collection('social_accounts').doc(id)));
    const byId = new Map(snaps.map((s) => [s.id, s.exists ? (s.data() as Doc | undefined)?.platform : undefined]));
    for (const row of missing) {
      const platform = byId.get(row.accountId as string);
      if (typeof platform === 'string' && platform) row.platform = platform;
    }
  } catch (error) {
    // error-reporting: log-only — a display field on a read-only view; the rows
    // are still right without it
    console.warn('[attention] account platform read failed:', error instanceof Error ? error.message : error);
  }
}
