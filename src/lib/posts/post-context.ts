import { getAdminDb } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { pausedAccountRefusal } from '@/lib/socials/paused-account-refusal';
import { pyGet, pythonIsoformat } from '@/lib/mcp/python-format';
import { bestTimesFor } from '@/lib/best-times/server';
import { buildWorkspacePerformance, type PerformanceRow } from '@/lib/metrics/performance';
import { isRateMetric, keyMetricFormula, metricScorer, type KeyMetric } from '@/lib/metrics/key-metric';
import { fetchPlatformPosts, fetchUnsupportedReason, isScheduledRow } from '@/lib/platforms/common/fetch-platform-posts';
import { listPinterestBoards, pinterestBoardsLookupFailure } from '@/lib/platforms/pinterest/boards';
import { recentInstagramTags } from '@/lib/platforms/instagram/tag-lookup';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import { slackChannelContext } from './slack-channel-input';
import { ensureValidToken } from '@/lib/platforms/common/token-utils';
import { capTierFromUser, dailyCapForTier, postingCapacity, queueStatus } from '@/lib/posts/daily-cap';
import { xUsageForOwner } from './x-allowance';
import { parsePostingSettings } from '@/lib/posts/posting-settings';
import { mediaFirstContext } from '@/lib/posts/post-readiness';
import { workspaceBlock } from '@/lib/workspaces/update-workspace';
import { followerSummariesForAgent, workspaceSocialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads';
import type { SocialAccount } from '@/types/database';
import { reportServerError } from '@/lib/server-error-reporting';
import { noConnectedAccount } from '@/lib/connections/no-connected-account';
import { didYouMean } from '@/lib/connections/closest-account';
import { youtubeChannelUrl } from '@/lib/platforms/display-handle';
import { platformHold, platformHoldPayload } from '@/lib/socials/platform-hold';
import { ownerHasDiscovery } from '@/lib/billing/analytics-access';
import { INSTAGRAM_CREATOR_READS_NEEDS, instagramCreatorReadsReconnectTarget } from '@/lib/platforms/discovery/instagram-reconnect';
import { instagramCreatorReadsReauthUrl } from '@/lib/platforms/discovery/instagram-reconnect-link';

/**
 * MCP `get_post_context`: the drafting bundle, in one call, behind the internal
 * `post-context` route.
 *
 * Before, the agent read the workspace, the accounts, the daily-cap count and
 * the plan in Python and then made one Next.js round trip each for the recent
 * posts (per account), the performance report, the best times and the
 * Pinterest boards. Here every read runs in-process and in parallel, through
 * the functions those routes call (`fetchPlatformPosts`,
 * `buildWorkspacePerformance`, `bestTimesFor`, `listPinterestBoards`,
 * `countRecentPublishes`, `capTierFromUser`).
 *
 * The shaping is a port of `get_post_context`, `_multi_account_context`,
 * `_resolve_account_for_platform`, `_connected_platforms_error`,
 * `_context_posts_for_accounts`, `_pinterest_board_context`, `_daily_cap_context`
 * (`server.py`), `account_performance` (`drafting_performance.py`), `_compact`
 * (`best_times.py`) and `fetch_boards` / `board_instruction`
 * (`pinterest_boards.py`), kept to their exact output
 * (`test/fixtures/post-context-contract.json`). The agent adds `mediaFirst`
 * (an instruction from the platform rules), its stamps and the first-draft
 * hint. An error result is returned as the tool returns it.
 */

type Doc = Record<string, unknown>;

const CONTEXT_POST_COUNT = 15;
const CONTEXT_POST_COUNT_MULTI = 8;
const CONTEXT_POST_CHARS = 600;
const TOP_POSTS = 5;
const TOP_POSTS_MULTI = 3;
const TOP_POST_CHARS = 280;
const PERFORMANCE_DAYS = 90;
const MIN_RANKED = 2;
const CANNOT_PUBLISH = new Set(['expired', 'needs_reconnection']);

/** The first `n` characters, as Python counts them (code points). */
const head = (text: string, n: number) => Array.from(text).slice(0, n).join('');
/** Python's `str.strip()` for the whitespace posts carry. */
const strip = (text: string) => text.replace(/^\s+|\s+$/g, '');
const isDict = (v: unknown): v is Doc => typeof v === 'object' && v !== null && !Array.isArray(v);
const truthyDict = (v: unknown): Doc => (isDict(v) && Object.keys(v).length ? v : {});

// ---------------------------------------------------------------------------
// Per-instance caches, as the agent kept them.
// ---------------------------------------------------------------------------

const POSTS_TTL_MS = 300_000;
const REPORT_TTL_MS = 3_600_000;
const postsCache = new Map<string, { at: number; posts: Doc[] }>();
const reportCache = new Map<string, { at: number; report: Doc }>();

/** Tests only. */
export function resetPostContextCaches(): void {
  postsCache.clear();
  reportCache.clear();
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

async function getAccount(accountId: string): Promise<Doc | null> {
  if (!isDocumentId(accountId)) return null;
  const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
  if (!snap.exists) return null;
  return { ...((snap.data() ?? {}) as Doc), id: snap.id };
}

const connectedSeconds = (a: Doc) => {
  const at = a.connectedAt as { toMillis?: () => number } | undefined;
  return at && typeof at.toMillis === 'function' ? at.toMillis() / 1000 : 0;
};

/** All active accounts for a platform, newest-connected first (`_active_platform_accounts`). */
async function activePlatformAccounts(workspaceId: string, platform: string | null): Promise<Doc[]> {
  const snap = await getAdminDb()
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('platform', '==', platform)
    .where('isActive', '==', true)
    .get();
  return snap.docs
    .map((d, i) => ({ a: { ...((d.data() ?? {}) as Doc), id: d.id }, i }))
    .sort((x, y) => connectedSeconds(y.a) - connectedSeconds(x.a) || x.i - y.i)
    .map(({ a }) => a);
}

async function resolveAccountForPlatform(
  workspaceId: string,
  platform: string | null,
  accountId: string | null,
  actorId: string,
): Promise<Doc> {
  if (accountId) {
    const acc = await getAccount(accountId);
    const label = platform ? `${platform} account` : 'account';
    const paused = pausedAccountRefusal(acc, workspaceId);
    if (paused) return { ...paused };
    if (!acc || acc.workspaceId !== workspaceId || (platform && acc.platform !== platform) || !acc.isActive) {
      // The id is usually stale (disconnected, or from another workspace);
      // naming the lookup is what gets the model to the right one.
      return { error: `No active ${label} '${accountId}' in this workspace. Call list_social_accounts to find the right account ID.${await didYouMean(workspaceId, accountId)}` };
    }
    return acc;
  }
  const candidates = await activePlatformAccounts(workspaceId, platform);
  if (!candidates.length) return noConnectedAccount(workspaceId, actorId, platform ?? '');
  if (candidates.length > 1) {
    return {
      error: 'account_ambiguous',
      message:
        `This workspace has ${candidates.length} active ${platform} accounts. ` +
        'Ask the user which one before drafting — do NOT guess. Then retry ' +
        "with that account's id as `account_id`.",
      ambiguousAccounts: candidates.map((c) => ({
        accountId: c.id,
        accountName: pyGet(c, 'accountName', ''),
        accountHandle: pyGet(c, 'accountHandle', ''),
        accountType: pyGet(c, 'accountType', 'personal'),
      })),
    };
  }
  return candidates[0];
}

function connectedPlatformsError(accounts: Doc[]): Doc {
  const platforms = [...new Set(accounts.map((a) => a.platform).filter((p): p is string => typeof p === 'string' && !!p))].sort();
  if (!accounts.length) {
    return {
      error:
        'This workspace has no connected social accounts. Ask the user to ' +
        'connect one with `get_connection_urls` before drafting.',
      // An expected refusal, not a defect: the code keeps it off the MCP error rate.
      code: 'no_connected_account',
    };
  }
  return {
    error:
      '`get_post_context` needs a `platform`. This workspace has ' +
      `${accounts.length} active account(s) across: ${platforms.join(', ')}. ` +
      'Retry with one platform key. If that platform has more than one ' +
      'account below, also pass its `accountId`.',
    code: 'invalid_arguments',
    connectedPlatforms: platforms,
    activeAccounts: accounts.map((a) => ({
      platform: pyGet(a, 'platform', ''),
      accountId: pyGet(a, 'id', ''),
      accountName: pyGet(a, 'accountName', ''),
      accountHandle: pyGet(a, 'accountHandle', ''),
      accountType: pyGet(a, 'accountType', 'personal'),
    })),
  };
}

// ---------------------------------------------------------------------------
// Recent posts: the account's voice
// ---------------------------------------------------------------------------

function shapePosts(posts: Doc[], limit: number): Doc[] {
  const shaped: Doc[] = [];
  for (const post of posts.slice(0, limit)) {
    const text = strip(typeof post.text === 'string' ? post.text : '');
    if (!text) continue;
    shaped.push({
      text: head(text, CONTEXT_POST_CHARS),
      publishedAt: post.publishedAt ?? null,
      metrics: truthyDict(post.engagementMetrics),
    });
  }
  return shaped;
}

/** What this workspace published THROUGH Antwork to the account (`get_published_posts_for_account`). */
async function publishedThroughAntwork(workspaceId: string, account: Doc, limit: number): Promise<Doc[]> {
  const platform = typeof account.platform === 'string' ? account.platform : '';
  const snap = await getAdminDb()
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('accountId', '==', account.id)
    .where('status', '==', 'published')
    .orderBy('scheduledFor', 'desc')
    .limit(limit)
    .get();
  const posts: Doc[] = [];
  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Doc;
    if (data.deletedAt) continue;
    const status = truthyDict(data.platformStatus)[platform];
    if (!isDict(status) || status.status !== 'success' || !status.postId) continue;
    const text = strip(String(truthyDict(data.content).text || ''));
    if (!text) continue;
    const pm = truthyDict(truthyDict(data.platformMetrics)[platform]);
    posts.push({ text, publishedAt: pythonIsoformat(data.scheduledFor), engagementMetrics: truthyDict(pm.metrics) });
  }
  return posts;
}

async function fetchedPosts(workspaceId: string, account: Doc, limit: number): Promise<Doc[]> {
  const key = `${workspaceId}:${account.id}`;
  const hit = postsCache.get(key);
  if (hit && Date.now() - hit.at <= POSTS_TTL_MS && hit.posts.length >= limit) return hit.posts;
  const outcome = await fetchPlatformPosts({
    workspaceId,
    accountId: String(account.id),
    platform: String(account.platform ?? ''),
    maxPosts: limit,
  });
  if (!outcome.ok) throw new Error(outcome.message);
  // As the agent received them: through JSON. A YouTube video scheduled in
  // Studio is not a published post, so it is not a recent one.
  const posts = JSON.parse(JSON.stringify(outcome.posts.filter((p) => !isScheduledRow(p)))) as Doc[];
  postsCache.set(key, { at: Date.now(), posts });
  return posts;
}

/** `{accountId: recentPosts}`; each account fails on its own and reads as no history. */
async function contextPosts(workspaceId: string, accounts: Doc[], limit: number): Promise<Record<string, Doc[]>> {
  const out: Record<string, Doc[]> = Object.fromEntries(accounts.filter((a) => a.id).map((a) => [a.id as string, []]));
  await Promise.all(
    accounts
      .filter((a) => a.id)
      .map(async (account) => {
        const id = account.id as string;
        try {
          if (fetchUnsupportedReason(account)) {
            // LinkedIn personal profiles cannot be read back from LinkedIn, so
            // what this workspace published through Antwork is the voice. Our
            // own query failing (a missing index) is a defect: reported.
            try {
              out[id] = shapePosts(await publishedThroughAntwork(workspaceId, account, limit), limit);
            } catch (error) {
              await reportServerError(error, 'post_context.stored_posts', { platform: account.platform });
            }
            return;
          }
          const health = (account.tokenHealthStatus as string | undefined) || 'healthy';
          if (CANNOT_PUBLISH.has(health)) return;
          out[id] = shapePosts(await fetchedPosts(workspaceId, account, limit), limit);
        } catch (error) {
          // error-reporting: log-only — a platform read (or the stored-posts
          // query behind a personal LinkedIn); drafting proceeds with less
          // context to imitate, as in the agent.
          console.warn('[post-context] recent posts unavailable for %s:', account.platform, error instanceof Error ? error.message : error);
        }
      }),
  );
  return out;
}

// ---------------------------------------------------------------------------
// Performance: what performed, measured
// ---------------------------------------------------------------------------

/**
 * What an account's top posts are ranked by, best signal first. The same
 * table as `KEY_METRIC_RANKING` (`src/lib/metrics/key-metric.ts`, where every
 * formula and its source lives), so the analytics page and the AI agree
 * about which post worked; `key-metric.test.ts` pins the two. An empty list
 * (a delivery network) ranks nothing.
 */
const RANKING: Record<string, readonly KeyMetric[]> = {
  instagram: ['sharesPerReach', 'likesPerReach', 'saves'],
  facebook: ['conversationPerReach', 'conversation', 'reach'],
  threads: ['conversationPerView', 'impressions'],
  tiktok: ['impressions', 'shares', 'engagement'],
  youtube: ['watchTimeSeconds', 'impressions', 'engagement'],
  x: ['conversationPerImpression', 'conversation'],
  linkedin: ['engagementPerImpression', 'impressions', 'engagement'],
  pinterest: ['saves', 'linkClicks', 'impressions'],
  bluesky: ['conversation'],
  mastodon: ['shares', 'engagement'],
  telegram: [],
  discord: [],
  slack: [],
  google_business: [],
};
const METRIC_FIELDS = [
  'likes', 'comments', 'shares', 'quotes', 'impressions', 'reach', 'saves', 'clicks', 'bookmarks',
  'linkClicks', 'profileVisits', 'follows', 'watchTimeSeconds',
];

/** A rate to four places, a count to one: what the AI reads as `score`. */
function roundScore(metric: KeyMetric, value: number): number {
  const places = isRateMetric(metric) ? 10_000 : 10;
  return Math.round(value * places) / places;
}

function measuredMetrics(row: Doc): Doc {
  const cells = truthyDict(row.metrics);
  const out: Doc = {};
  for (const field of METRIC_FIELDS) {
    const cell = truthyDict(cells[field]);
    if (cell.state === 'measured' && cell.value !== null && cell.value !== undefined) out[field] = cell.value;
  }
  if (row.engagement !== null && row.engagement !== undefined) out.engagement = row.engagement;
  if (row.avgWatchTimeSeconds !== null && row.avgWatchTimeSeconds !== undefined) out.avgWatchTimeSeconds = row.avgWatchTimeSeconds;
  const basis = truthyDict(cells.impressions).basis;
  if (basis && 'impressions' in out) out.reachBasis = basis;
  return out;
}

/** `drafting_performance.account_performance`. Exported for its ranking test. */
export function accountPerformance(report: Doc | null, accountId: string, platform: string, followers: Doc | undefined, top: number): Doc | null {
  const rows = Array.isArray(report?.rows) ? (report!.rows as Doc[]) : [];
  const accountRows = rows
    .filter((row) => row.accountId === accountId)
    .map((row) => ({ row, metrics: measuredMetrics(row) }))
    .filter((p) => Object.keys(p.metrics).length);
  // The report's rows are `PerformanceRow`s through JSON: cells keep their shape.
  const typed = accountRows.map((p) => p.row as unknown as PerformanceRow);

  const block: Doc = {};
  if (followers && Object.keys(followers).length) block.followers = followers;

  const scored = (RANKING[platform] ?? [])
    .map((metric) => {
      const score = metricScorer(metric, typed);
      return { metric, scores: typed.map(score) };
    })
    .find(({ scores }) => scores.filter((v) => v !== null).length >= MIN_RANKED);
  if (scored) {
    const { metric, scores } = scored;
    const ranked = accountRows
      .map((p, i) => ({ p, i, score: scores[i] }))
      .filter((x): x is { p: (typeof accountRows)[number]; i: number; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .map(({ p, score }) => ({
        postId: p.row.postId ?? null,
        text: head(typeof p.row.text === 'string' ? p.row.text : '', TOP_POST_CHARS),
        publishedAt: p.row.publishedAt ?? null,
        metrics: p.metrics,
        score: roundScore(metric, score),
      }));
    block.rankedBy = metric;
    block.rankedByMeans = keyMetricFormula(platform, metric);
    block.topPosts = ranked.slice(0, top);
    block.postsCompared = ranked.length;
    block.windowDays = PERFORMANCE_DAYS;
  }
  return Object.keys(block).length ? block : null;
}

async function performanceReport(workspaceId: string): Promise<Doc | null> {
  const hit = reportCache.get(workspaceId);
  if (hit && Date.now() - hit.at < REPORT_TTL_MS) return hit.report;
  try {
    // The window the `performance` route builds for 90 days.
    const to = new Date(Date.now());
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - (PERFORMANCE_DAYS - 1));
    from.setUTCHours(0, 0, 0, 0);
    const report = JSON.parse(
      JSON.stringify(await buildWorkspacePerformance(workspaceId, { from, to, limit: 200 })),
    ) as Doc;
    reportCache.set(workspaceId, { at: Date.now(), report });
    return report;
  } catch (error) {
    // error-reporting: log-only — best-effort enrichment of the drafting
    // bundle; get_performance reports the same builder's failures.
    console.warn('[post-context] performance unavailable:', error instanceof Error ? error.message : error);
    return null;
  }
}

async function performanceContext(workspaceId: string, accounts: Doc[], top: number): Promise<Record<string, Doc>> {
  const ids = accounts.map((a) => a.id).filter((id): id is string => typeof id === 'string' && !!id);
  if (!ids.length) return {};
  const [report, counts] = await Promise.all([
    performanceReport(workspaceId),
    followerSummariesForAgent(ids).catch((error: unknown) => {
      // error-reporting: log-only — best-effort enrichment; the bundle stands without follower counts.
      console.warn('[post-context] follower summaries unavailable:', error instanceof Error ? error.message : error);
      return {} as Record<string, Doc>;
    }),
  ]);
  const out: Record<string, Doc> = {};
  for (const account of accounts) {
    const id = account.id as string;
    if (!id) continue;
    const block = accountPerformance(report, id, String(account.platform || ''), counts[id], top);
    if (block) out[id] = block;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Best times, boards, daily cap
// ---------------------------------------------------------------------------

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const BASIS: Array<[string, string]> = [
  ['yours', "this account's own posts"],
  ['antwork', 'Antwork accounts on this network'],
  ['common', 'published research'],
];

function compactBestTimes(best: Doc): Doc {
  const top = Array.isArray(best.top) ? best.top : [];
  const windows = top
    .filter((w): w is Doc => isDict(w) && Math.trunc(Number(w.day ?? -1)) >= 0 && Math.trunc(Number(w.day ?? -1)) < 7)
    .map((w) => ({
      day: DAYS[Math.trunc(Number(w.day))],
      time: `${String(Math.trunc(Number(w.hour))).padStart(2, '0')}:00`,
      basis: pyGet(w, 'basis', 'common'),
    }));
  return {
    timezone: best.timezone || 'UTC',
    basedOnPosts: Math.trunc(Number(best.basedOnPosts || 0)),
    windows,
    howToUse:
      'Best windows, best first. Each `basis` says what it rests on (' +
      BASIS.map(([k, v]) => `${k}: ${v}`).join('; ') +
      '). When the user asks to post at their best time, schedule_post at the next ' +
      'of these windows in `timezone`, and say what it is based on.',
  };
}

async function bestTimesContext(workspaceId: string, accounts: Doc[]): Promise<Record<string, Doc>> {
  if (!accounts.length) return {};
  try {
    const entries = await Promise.all(
      accounts.slice(0, 10).map(async (a) => {
        const best = await bestTimesFor(workspaceId, { id: String(a.id), platform: String(a.platform ?? '') });
        return [String(a.id), compactBestTimes(JSON.parse(JSON.stringify(best)) as Doc)] as const;
      }),
    );
    return Object.fromEntries(entries);
  } catch (error) {
    // error-reporting: log-only — enrichment of a drafting context; it must not cost it.
    console.warn('[post-context] best times unavailable:', error instanceof Error ? error.message : error);
    return {};
  }
}

function boardInstruction(boards: Doc[] | null): string {
  if (boards === null) {
    return (
      'Pinterest publishes every pin to a board, and the boards could not be ' +
      'loaded right now. If the user names a board, pass its id as ' +
      '`pinterest_board_id`; otherwise Antwork uses the account\'s first board.'
    );
  }
  if (!boards.length) {
    return (
      'This Pinterest account has NO boards, and Pinterest cannot publish a pin ' +
      'without one. Tell the user before drafting. A board can be made by ' +
      'update_post with `platform_options: {"newBoardName": "<name>"}` ' +
      'on the draft (the pin is then set to it), in the draft\'s Pinterest ' +
      'settings in the Antwork composer (`settingsUrl`), or on pinterest.com. ' +
      'Scheduling and publishing will refuse until one exists.'
    );
  }
  if (boards.length === 1) {
    return `Pins go to the account's only board, "${boards[0].name}". No need to ask.`;
  }
  return (
    'Pinterest publishes every pin to a board and this account has several. ' +
    'Ask the user which one (or infer it from the topic and say so), then pass ' +
    'its id as `pinterest_board_id` to create_post / update_post, or on its ' +
    'entry in create_post(posts=...). Without one, the first board is used.'
  );
}

async function boardContext(account: Doc): Promise<Doc> {
  // Slack's destination is a channel, listed like Pinterest's boards.
  if ((account.platform || '') === 'slack') return slackChannelContext(account as unknown as SocialAccount);
  if ((account.platform || '') !== 'pinterest') return {};
  let boards: Doc[] | null = null;
  let boardsError: string | undefined;
  try {
    const expiresAt = account.expiresAt as { toDate?: () => Date } | undefined;
    const token = await ensureValidToken(
      { ...account, expiresAt: expiresAt?.toDate?.() ?? account.expiresAt } as unknown as SocialAccount,
      'pinterest',
      refreshPinterestToken,
    );
    const listed = (await listPinterestBoards(token)) as unknown as Doc[];
    boards = listed.filter((b) => isDict(b) && b.id).map((b) => ({ id: b.id, name: pyGet(b, 'name', '') }));
  } catch (error) {
    // error-reporting: log-only — Pinterest refusing the lookup (expired
    // token, outage) is relayed to the model, as the boards route does.
    boardsError = pinterestBoardsLookupFailure(error).message;
  }
  return { boards, boardInstruction: boardInstruction(boards), ...(boardsError ? { boardsError } : {}) };
}

/**
 * Instagram: the handles this account tagged on its media before, so the
 * model can offer them (Instagram has no username search). Others: nothing.
 */
async function tagContext(workspaceId: string, account: Doc): Promise<Doc> {
  if (account.platform !== 'instagram' || !account.id) return {};
  try {
    const recentTags = await recentInstagramTags(workspaceId, String(account.id));
    return recentTags.length ? { recentTags } : {};
  } catch (error) {
    // Our own query (an index gone missing) is a defect; drafting proceeds without it.
    await reportServerError(error, 'post_context.recent_tags', { platform: 'instagram' });
    return {};
  }
}

/**
 * Where the workspace's billing owner stands on X this cycle (`xUsageForOwner`):
 * the fair-use ceiling, included link posts and link credits, so the model can
 * tell the user before a schedule is refused. Only when an X account is in play.
 */
async function xUsageContext(workspaceId: string): Promise<Doc> {
  try {
    const ownerId = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).get('ownerId');
    if (typeof ownerId !== 'string' || !ownerId) return {};
    const usage = await xUsageForOwner(ownerId);
    return usage ? { xUsage: usage } : {};
  } catch (error) {
    // error-reporting: log-only — advice for drafting; the commit enforces the
    // same rules and answers for itself.
    console.warn('[post-context] x usage read failed:', error instanceof Error ? error.message : error);
    return {};
  }
}

/**
 * Per Instagram account in play, the line that tells the AI reading other
 * creators needs one reconnect, with the signed link (#2765). Only where it
 * would be refused with `instagram_reconnect_for_discovery`: a paid owner and
 * no Instagram account in the workspace on the Facebook-based login.
 */
async function creatorReadsContext(workspaceId: string, actorId: string, inPlay: Doc[]): Promise<Record<string, Doc>> {
  const instagram = inPlay.filter((a) => a.platform === 'instagram');
  if (!instagram.length) return {};
  try {
    const all = await activePlatformAccounts(workspaceId, 'instagram');
    if (!instagramCreatorReadsReconnectTarget(all)) return {};
    const ownerId = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).get('ownerId');
    if (!(await ownerHasDiscovery(typeof ownerId === 'string' && ownerId ? ownerId : undefined))) return {};
    const out: Record<string, Doc> = {};
    for (const account of instagram) {
      const id = account.id as string;
      const url = actorId ? await instagramCreatorReadsReauthUrl(workspaceId, id, actorId) : null;
      out[id] = {
        creatorReads: {
          available: false,
          note:
            `Reading other Instagram creators (fetch_platform_posts with source "account") needs this account on ${INSTAGRAM_CREATOR_READS_NEEDS}. ` +
            'Moving it takes a reconnect; its posts and schedule stay.' +
            (url ? '' : ' In Antwork: Connections, the account\'s menu, "Reconnect with Facebook login".'),
          ...(url ? { reauthUrl: url } : {}),
        },
      };
    }
    return out;
  } catch (error) {
    // error-reporting: log-only — advice for drafting; fetch_platform_posts answers for itself.
    console.warn('[post-context] creator reads read failed:', error instanceof Error ? error.message : error);
    return {};
  }
}

async function capTier(userId: string): Promise<'free' | 'paid'> {
  if (!userId) return 'free';
  try {
    const snap = await getAdminDb().collection('users').doc(userId).get();
    return capTierFromUser(snap.exists ? ((snap.data() ?? {}) as Doc) : {});
  } catch (error) {
    // error-reporting: log-only — the context falls back to the free cap, the
    // lower number, which never overstates what is allowed.
    console.warn('[post-context] cap tier read failed:', error instanceof Error ? error.message : error);
    return 'free';
  }
}

async function dailyCapContext(account: Doc, tier: 'free' | 'paid', workspaceTimeZone?: string | null): Promise<Doc> {
  // The owner's own rules (`posting`), so an agent reads the limit and the
  // slots here instead of counting the account's posts itself.
  const posting = parsePostingSettings(account.posting);
  const [cap, queue] = await Promise.all([
    dailyCapForTier(
      {
        id: String(account.id),
        platform: String(account.platform ?? ''),
        ...(account.workspaceId ? { workspaceId: String(account.workspaceId) } : {}),
        posting,
      },
      tier,
    ),
    queueContext(account, tier, posting, workspaceTimeZone),
  ]);
  // Read after the cap: no room is the case that needs the longer read.
  const capacity =
    cap?.remaining !== undefined && account.id && account.workspaceId
      ? await postingCapacity({
          accountId: String(account.id),
          workspaceId: String(account.workspaceId),
          platform: String(account.platform ?? ''),
          tier,
          posting,
          remaining: cap.remaining,
        })
      : null;
  return {
    ...(capacity ?? {}),
    ...(cap ? { dailyPostCap: cap } : {}),
    ...(posting ? { posting } : {}),
    ...(queue ? { queue } : {}),
  };
}

/** The workspace's posting timezone, as `readWorkspace` returns it. */
function workspaceTimeZoneOf(workspace: Doc): string | null {
  return typeof workspace.timezone === 'string' && workspace.timezone ? workspace.timezone : null;
}

/** `queueStatus` for an account with slots; null without slots or when unreadable. */
async function queueContext(
  account: Doc,
  tier: 'free' | 'paid',
  posting: ReturnType<typeof parsePostingSettings>,
  workspaceTimeZone?: string | null,
): Promise<Doc | null> {
  if (!posting?.slots?.length || !account.id || !account.workspaceId) return null;
  try {
    const status = await queueStatus({
      accountId: String(account.id),
      workspaceId: String(account.workspaceId),
      platform: String(account.platform ?? ''),
      tier,
      posting,
      workspaceTimeZone,
    });
    if (!status) return null;
    return {
      ...status,
      fill:
        status.free > 0
          ? `${status.free} more post${status.free === 1 ? '' : 's'} fit this account's slots in the next ${status.days} days: ` +
            'schedule_post(post_ids=[...], scheduled_for="next_slot") fills them in order in one call.'
          : `Every slot in the next ${status.days} days is taken or full under the daily limits.`,
    };
  } catch (error) {
    // error-reporting: log-only — best-effort enrichment; the context goes without it.
    console.warn('[post-context] queue status unavailable:', error instanceof Error ? error.message : error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// The bundle
// ---------------------------------------------------------------------------

async function readWorkspace(workspaceId: string): Promise<Doc | null> {
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  return snap.exists ? workspaceBlock(workspaceId, (snap.data() ?? {}) as Doc) as unknown as Doc : null;
}

const tokenHealth = (a: Doc) => a.tokenHealthStatus || 'healthy';

/**
 * `platformHold`, as `list_social_accounts` answers it: a platform holding this
 * account (`platform-hold.ts`), so a draft for it would fail until the owner acts
 * there. Without it an assistant drafted and scheduled into an Instagram-restricted
 * account for days, one refused post at a time (#3609).
 */
function holdOf(account: Doc): Doc {
  const hold = platformHold(account);
  return hold ? { platformHold: platformHoldPayload(hold) } : {};
}

/**
 * A YouTube account's `channelUrl`, beside its `accountName` (the channel's
 * name): which channel the draft goes to, for a Google login holding a
 * personal and a Brand Account channel, where a draft can go to the wrong one.
 */
function channelOf(account: Doc): Doc {
  const channelUrl = youtubeChannelUrl(account);
  return channelUrl ? { channelUrl } : {};
}

export interface PostContextInput {
  workspaceId: string;
  actorId: string;
  platform?: string | null;
  accountId?: string | null;
  accountIds?: unknown[] | null;
}

/** The bundle for one account (`platform` / `accountId`), or with `accountIds` for several. */
/** `media`, for a network that cannot publish without it: what it needs, and that a caption-only draft still saves. */
function mediaFirst(platform: string): Doc {
  const media = mediaFirstContext(platform);
  return media ? { media } : {};
}

/** Up to this many accounts, a call naming none gets them all. */
const WHOLE_WORKSPACE_CONTEXT_MAX = 4;

export async function postContext(input: PostContextInput): Promise<Doc> {
  if (input.accountIds && input.accountIds.length) return multiAccountContext(input.workspaceId, input.actorId, input.accountIds);

  const { workspaceId } = input;
  let platform = input.platform ?? null;
  let accountId = input.accountId || null;
  if (platform === null && !accountId) {
    const accounts = await workspaceSocialAccountsForAgent(workspaceId);
    // A small workspace answers for every account at once, as `account_ids`
    // would: a refusal there only costs a retry.
    if (accounts.length > 1 && accounts.length <= WHOLE_WORKSPACE_CONTEXT_MAX) {
      return multiAccountContext(workspaceId, input.actorId, accounts.map((a) => a.id));
    }
    if (accounts.length !== 1) return connectedPlatformsError(accounts);
    accountId = accounts[0].id as string;
  }

  const account = await resolveAccountForPlatform(workspaceId, platform, accountId, input.actorId);
  if (account.error) return account;
  platform = platform || (account.platform as string) || '';
  const sid = account.id as string;
  const workspace = await readWorkspace(workspaceId);
  if (!workspace) return { error: 'Workspace not found.' };

  const asPlatform = { ...account, platform };
  const [postsBy, performance, timing, boards, cap, tagged, xUsage, creatorReads] = await Promise.all([
    contextPosts(workspaceId, [account], CONTEXT_POST_COUNT),
    performanceContext(workspaceId, [asPlatform], TOP_POSTS),
    bestTimesContext(workspaceId, [account]),
    boardContext(account),
    capTier(input.actorId).then((tier) => dailyCapContext(asPlatform, tier, workspaceTimeZoneOf(workspace))),
    tagContext(workspaceId, asPlatform),
    platform === 'x' ? xUsageContext(workspaceId) : Promise.resolve({}),
    creatorReadsContext(workspaceId, input.actorId, [asPlatform]),
  ]);

  return {
    workspace,
    ...xUsage,
    account: {
      platform,
      accountId: sid,
      accountName: pyGet(account, 'accountName', ''),
      accountHandle: pyGet(account, 'accountHandle', ''),
      ...channelOf(asPlatform),
      tokenHealthStatus: tokenHealth(account),
      ...holdOf(account),
      ...boards,
      ...cap,
      ...tagged,
      ...mediaFirst(platform),
      ...(creatorReads[sid] ?? {}),
    },
    recentPosts: postsBy[sid] ?? [],
    ...(performance[sid] ? { performance: performance[sid] } : {}),
    ...(timing[sid] ? { bestTimes: timing[sid] } : {}),
  };
}

async function multiAccountContext(workspaceId: string, actorId: string, accountIds: unknown[]): Promise<Doc> {
  const wanted = [...new Set(accountIds.filter((a): a is string => typeof a === 'string' && !!a))];
  if (!wanted.length) return { error: 'account_ids must contain at least one social account ID.' };

  const workspace = await readWorkspace(workspaceId);
  if (!workspace) return { error: 'Workspace not found.' };

  const fetched = await Promise.all(wanted.map((id) => getAccount(id)));
  const accounts: Doc[] = [];
  const unknown: string[] = [];
  wanted.forEach((id, i) => {
    const account = fetched[i];
    if (!account || account.workspaceId !== workspaceId || !account.isActive) unknown.push(id);
    else accounts.push(account);
  });
  if (!accounts.length) {
    return {
      error: 'No usable accounts.',
      message: 'None of those account IDs are active in this workspace. Call list_social_accounts for the current IDs.',
      unknownAccountIds: unknown,
    };
  }

  const perAccount = accounts.length === 1 ? CONTEXT_POST_COUNT : CONTEXT_POST_COUNT_MULTI;
  const [postsBy, performance, timing, boards, tier, tagged, xUsage, creatorReads] = await Promise.all([
    contextPosts(workspaceId, accounts, perAccount),
    performanceContext(workspaceId, accounts, TOP_POSTS_MULTI),
    bestTimesContext(workspaceId, accounts),
    Promise.all(accounts.map((a) => boardContext(a))),
    capTier(actorId),
    Promise.all(accounts.map((a) => tagContext(workspaceId, a))),
    accounts.some((a) => a.platform === 'x') ? xUsageContext(workspaceId) : Promise.resolve({}),
    creatorReadsContext(workspaceId, actorId, accounts),
  ]);
  const caps = await Promise.all(accounts.map((a) => dailyCapContext(a, tier, workspaceTimeZoneOf(workspace))));

  const payload: Doc = {
    workspace,
    ...xUsage,
    accounts: accounts.map((account, i) => {
      const id = account.id as string;
      return {
        platform: pyGet(account, 'platform', ''),
        accountId: id,
        accountName: pyGet(account, 'accountName', ''),
        accountHandle: pyGet(account, 'accountHandle', ''),
        ...channelOf(account),
        tokenHealthStatus: tokenHealth(account),
        ...holdOf(account),
        ...boards[i],
        ...caps[i],
        ...tagged[i],
        ...mediaFirst(String(pyGet(account, 'platform', ''))),
        ...(creatorReads[id] ?? {}),
        recentPosts: postsBy[id] ?? [],
        ...(performance[id] ? { performance: performance[id] } : {}),
        ...(timing[id] ? { bestTimes: timing[id] } : {}),
      };
    }),
    voiceReminder:
      "Each account's recentPosts are ITS voice. Write a separate variant " +
      'per account from its own list — never one body reused across them.',
  };
  if (unknown.length) payload.unknownAccountIds = unknown;
  return payload;
}
