/**
 * What `get_performance` (MCP) and `GET /api/v1/analytics/performance?findings=1`
 * say about a window, beyond the tables: the comparisons an agent used to
 *
 * Every finding is a comparison of numbers in the same answer, with a floor
 * below which it says "not enough data" instead of a verdict. Nothing is
 * invented: a total over nothing measured stays null. Phrased as facts, never
 * as instructions, because ChatGPT flags imperative tool output.
 *
 * `computeFindings` is pure; `buildPerformanceFindings` gathers its inputs
 * (best times, daily caps, the workspace timezone).
 */
import { bestTimesForAccount, type BestTimes } from '@/lib/best-times/engine';
import { getBenchmark, loadPublishedPosts, workspaceTimezone } from '@/lib/best-times/server';
import { dailyCapPosition, type DailyCapPosition } from '@/lib/posts/daily-cap';
import { TIME_BANDS } from './analytics-summary';
import { previousWindowStart, type PerformanceRow, type PlatformSummary, type WorkspacePerformance } from './performance-core';

/** Rated posts needed before naming a top and a bottom three that do not overlap. */
export const MIN_RATED_POSTS = 6;
/** Posts in the top and bottom lists. */
const RANKED = 3;
/** Accounts the per-account findings cover, as `get_post_context` caps its best times. */
const MAX_ACCOUNTS = 10;

type Change = { current: number | null; previous: number | null; change: number | null };

export interface PlatformComparison {
  platform: string;
  posts: { current: number; previous: number };
  engagement: Change;
  /** The platform's reach-family headline, compared only when both windows count the same thing. */
  reach: Change & { basis: string | null };
  /** Engagement rate in percent; `changePoints` is the difference in percentage points. */
  rate: { current: number | null; previous: number | null; changePoints: number | null };
}

export interface RankedPost {
  postId: string;
  platform: string;
  accountId: string | null;
  publishedAt: string | null;
  rate: number;
  engagement: number | null;
  format: string | null;
  characters: number;
  hashtags: number;
  weekday: string | null;
  hour: number | null;
  excerpt: string;
}

export interface SharedTrait {
  trait: 'platform' | 'format' | 'weekday' | 'timeOfDay' | 'length' | 'hashtags';
  value: string;
  /** How many of the top posts have it, and how many of the bottom posts. */
  top: number;
  bottom: number;
}

export interface BestWindows {
  accountId: string;
  platform: string;
  timezone: string;
  /** Rated posts of this account the windows rest on. */
  basedOnPosts: number;
  /** Windows from the account's own posts, best first. Empty when it has too few. */
  fromOwnPosts: Array<{ day: string; time: string }>;
  /** When `fromOwnPosts` is empty: windows from other Antwork accounts or published research, labelled. */
  fallback: Array<{ day: string; time: string; basis: 'antwork' | 'common' }>;
}

export interface FollowerChange {
  accountId: string;
  accountName: string | null;
  platform: string | null;
  startDate: string;
  endDate: string;
  start: number;
  end: number;
  change: number;
}

export interface PostAgainToday {
  accountId: string;
  platform: string;
  publishedLast24h: number | null;
  scheduledNext24h: number | null;
  dailyCap: number | null;
  remaining: number | null;
  /** Median posts on the days this account published in the window; null with no posting day. */
  typicalPerPostingDay: number | null;
  postingDays: number;
  summary: string;
}

export interface PerformanceFindings {
  timezone: string;
  comparison: { previousFrom: string | null; previousTo: string | null; platforms: PlatformComparison[] };
  ranking:
    | { enoughData: true; ratedPosts: number; top: RankedPost[]; bottom: RankedPost[]; sharedTraits: SharedTrait[] }
    | { enoughData: false; ratedPosts: number; needed: number };
  bestWindows: BestWindows[];
  followers: FollowerChange[];
  postAgainToday: PostAgainToday[];
}

type Row = Record<string, unknown>;

const change = (current: number | null, previous: number | null): Change => ({
  current,
  previous,
  change: current !== null && previous !== null && previous !== 0 ? Math.round(((current - previous) / previous) * 1000) / 1000 : null,
});

const headline = (s: PlatformSummary): number | null => s.totals.impressions ?? s.totals.reach ?? null;

export function compareWindows(current: PlatformSummary[], previous: PlatformSummary[] | undefined): PlatformComparison[] {
  return current.map((cur) => {
    const prev = previous?.find((p) => p.platform === cur.platform);
    // A basis that moved (Facebook gaining views) is a different number, not a change.
    const sameBasis = !!prev && (prev.reachBasis ?? null) === (cur.reachBasis ?? null);
    return {
      platform: cur.platform,
      posts: { current: cur.postCount, previous: prev?.postCount ?? 0 },
      engagement: change(cur.engagement, prev?.engagement ?? null),
      reach: { ...change(headline(cur), sameBasis && prev ? headline(prev) : null), basis: cur.reachBasis ?? null },
      rate: {
        current: cur.rate,
        previous: prev?.rate ?? null,
        changePoints: cur.rate !== null && prev && prev.rate !== null ? Math.round((cur.rate - prev.rate) * 10) / 10 : null,
      },
    };
  });
}

/** Weekday name and hour of `iso` in `timeZone`. */
export function localSlot(iso: string | null, timeZone: string): { weekday: string | null; hour: number | null } {
  if (!iso) return { weekday: null, hour: null };
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return { weekday: null, hour: null };
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', hour: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value);
  return { weekday: parts.find((p) => p.type === 'weekday')?.value ?? null, hour: Number.isFinite(hour) ? hour : null };
}

const lengthBucket = (n: number) => (n <= 100 ? 'short (≤100 characters)' : n <= 400 ? 'medium (101-400 characters)' : 'long (over 400 characters)');
const bandOf = (hour: number | null) => {
  if (hour === null) return null;
  const band = TIME_BANDS.find((b) => hour >= b.startHour && hour < b.endHour);
  return band ? `${String(band.startHour).padStart(2, '0')}:00-${String(band.endHour).padStart(2, '0')}:00` : null;
};

function rankedPost(row: PerformanceRow, timeZone: string): RankedPost {
  const text = row.text ?? '';
  const { weekday, hour } = localSlot(row.publishedAt, timeZone);
  return {
    postId: row.postId,
    platform: row.platform,
    accountId: row.accountId ?? null,
    publishedAt: row.publishedAt,
    rate: row.rate as number,
    engagement: row.engagement,
    format: row.format ?? null,
    characters: [...text].length,
    hashtags: (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length,
    weekday,
    hour,
    excerpt: [...text].slice(0, 80).join(''),
  };
}

function traitsOf(p: RankedPost): Array<[SharedTrait['trait'], string]> {
  const out: Array<[SharedTrait['trait'], string]> = [['platform', p.platform], ['length', lengthBucket(p.characters)]];
  if (p.format) out.push(['format', p.format]);
  if (p.weekday) out.push(['weekday', p.weekday]);
  const band = bandOf(p.hour);
  if (band) out.push(['timeOfDay', band]);
  out.push(['hashtags', p.hashtags ? 'with hashtags' : 'no hashtags']);
  return out;
}

/** Traits most of the top posts share and fewer of the bottom ones do. */
export function sharedTraits(top: RankedPost[], bottom: RankedPost[]): SharedTrait[] {
  const count = (posts: RankedPost[]) => {
    const m = new Map<string, number>();
    for (const p of posts) for (const [t, v] of traitsOf(p)) m.set(`${t}\u0000${v}`, (m.get(`${t}\u0000${v}`) ?? 0) + 1);
    return m;
  };
  const topCounts = count(top);
  const bottomCounts = count(bottom);
  const out: SharedTrait[] = [];
  for (const [key, n] of topCounts) {
    const b = bottomCounts.get(key) ?? 0;
    if (n * 2 > top.length && n > b) {
      const [trait, value] = key.split('\u0000') as [SharedTrait['trait'], string];
      out.push({ trait, value, top: n, bottom: b });
    }
  }
  return out.sort((a, b) => b.top - b.bottom - (a.top - a.bottom));
}

export function rankPosts(rows: PerformanceRow[], timeZone: string): PerformanceFindings['ranking'] {
  const rated = rows.filter((r) => r.rate !== null);
  if (rated.length < MIN_RATED_POSTS) return { enoughData: false, ratedPosts: rated.length, needed: MIN_RATED_POSTS };
  const sorted = [...rated].sort((a, b) => (b.rate as number) - (a.rate as number));
  const top = sorted.slice(0, RANKED).map((r) => rankedPost(r, timeZone));
  const bottom = sorted.slice(-RANKED).reverse().map((r) => rankedPost(r, timeZone));
  return { enoughData: true, ratedPosts: rated.length, top, bottom, sharedTraits: sharedTraits(top, bottom) };
}

const DAYS_MONDAY_FIRST = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function bestWindowsFrom(accountId: string, best: BestTimes): BestWindows {
  const windows = best.top.filter((w) => w.day >= 0 && w.day < 7);
  const fmt = (w: { day: number; hour: number }) => ({
    day: DAYS_MONDAY_FIRST[w.day],
    time: `${String(Math.trunc(w.hour)).padStart(2, '0')}:00`,
  });
  const own = windows.filter((w) => w.basis === 'yours').map(fmt);
  return {
    accountId,
    platform: best.platform,
    timezone: best.timezone,
    basedOnPosts: best.basedOnPosts,
    fromOwnPosts: own,
    fallback: own.length
      ? []
      : windows.filter((w) => w.basis !== 'yours').map((w) => ({ ...fmt(w), basis: w.basis as 'antwork' | 'common' })),
  };
}

/** First and last measured follower count per account inside the history's window. */
export function followerChanges(rows: Row[]): FollowerChange[] {
  const byAccount = new Map<string, Row[]>();
  for (const r of rows) {
    if (typeof r.accountId !== 'string' || typeof r.followers !== 'number' || typeof r.date !== 'string') continue;
    byAccount.set(r.accountId, [...(byAccount.get(r.accountId) ?? []), r]);
  }
  const out: FollowerChange[] = [];
  for (const [accountId, list] of byAccount) {
    const sorted = [...list].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (sorted.length < 2) continue;
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    out.push({
      accountId,
      accountName: typeof last.accountName === 'string' ? last.accountName : null,
      platform: typeof last.platform === 'string' ? last.platform : null,
      startDate: String(first.date),
      endDate: String(last.date),
      start: first.followers as number,
      end: last.followers as number,
      change: (last.followers as number) - (first.followers as number),
    });
  }
  return out;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Posts per local day for one account, on the days it published. */
function postingDays(rows: PerformanceRow[], accountId: string, timeZone: string): number[] {
  const perDay = new Map<string, number>();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  for (const r of rows) {
    if (r.accountId !== accountId || !r.publishedAt) continue;
    const key = day.format(new Date(r.publishedAt));
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  return [...perDay.values()];
}

export function postAgainToday(
  account: { id: string; platform: string },
  cap: DailyCapPosition | null,
  rows: PerformanceRow[],
  timeZone: string,
): PostAgainToday {
  const days = postingDays(rows, account.id, timeZone);
  const typical = median(days);
  const published = cap?.publishedLast24h ?? null;
  const scheduled = cap?.scheduledNext24h ?? null;
  const parts: string[] = [];
  if (published !== null) parts.push(`${published} published in the last 24 hours`);
  if (scheduled !== null) parts.push(`${scheduled} scheduled in the next 24 hours`);
  if (typical !== null) {
    parts.push(`on the days it posts, this account usually publishes ${typical} (${days.length} posting day${days.length === 1 ? '' : 's'} in this window)`);
  } else {
    parts.push('no posting days in this window to compare with');
  }
  if (cap?.remaining !== undefined) parts.push(`${cap.remaining} of ${cap.limit} left in the rolling 24-hour cap`);
  return {
    accountId: account.id,
    platform: account.platform,
    publishedLast24h: published,
    scheduledNext24h: scheduled,
    dailyCap: cap?.limit ?? null,
    remaining: cap?.remaining ?? null,
    typicalPerPostingDay: typical,
    postingDays: days.length,
    summary: `${parts.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()),
  };
}

export interface FindingsInput {
  report: WorkspacePerformance;
  followerRows: Row[];
  accounts: Array<{ id: string; platform: string }>;
  bestTimes: Map<string, BestTimes>;
  caps: Map<string, DailyCapPosition | null>;
  timezone: string;
  previousWindow: { from: string; to: string } | null;
}

export function computeFindings(input: FindingsInput): PerformanceFindings {
  const { report, timezone } = input;
  return {
    timezone,
    comparison: {
      previousFrom: input.previousWindow?.from ?? null,
      previousTo: input.previousWindow?.to ?? null,
      platforms: compareWindows(report.platforms, report.previous),
    },
    ranking: rankPosts(report.rows, timezone),
    bestWindows: input.accounts.flatMap((a) => {
      const best = input.bestTimes.get(a.id);
      return best ? [bestWindowsFrom(a.id, best)] : [];
    }),
    followers: followerChanges(input.followerRows).filter((f) => input.accounts.some((a) => a.id === f.accountId)),
    postAgainToday: input.accounts.map((a) => postAgainToday(a, input.caps.get(a.id) ?? null, report.rows, timezone)),
  };
}

/** The window of equal length right before `from`, as `buildWorkspacePerformance` compares it. */
export function previousWindowOf(from: Date, to: Date): { from: string; to: string } {
  return { from: previousWindowStart(from, to).toISOString(), to: from.toISOString() };
}

/**
 * The findings for a report built with `compare: true`. `followerRows` is the
 * `followers` table of `workspaceEngagementHistory` for the same window.
 * Per-account reads (best times, daily caps) cover the first ten active
 * accounts in view, as `get_post_context` does.
 */
export async function buildPerformanceFindings(input: {
  workspaceId: string;
  actorId: string;
  report: WorkspacePerformance;
  followerRows: Row[];
  from: Date;
  to: Date;
  platform?: string;
  accountId?: string;
}): Promise<PerformanceFindings> {
  const accounts = input.report.accounts
    .filter((a) => a.isActive)
    .filter((a) => (input.accountId ? a.id === input.accountId : !input.platform || a.platform === input.platform))
    .slice(0, MAX_ACCOUNTS)
    .map((a) => ({ id: a.id, platform: a.platform }));
  const [posts, benchmark, tz] = await Promise.all([
    loadPublishedPosts(input.workspaceId),
    getBenchmark(),
    workspaceTimezone(input.workspaceId),
  ]);
  const timezone = tz ?? 'UTC';
  const caps = await Promise.all(
    accounts.map((a) =>
      dailyCapPosition({ ...a, workspaceId: input.workspaceId }, input.actorId).catch((error: unknown) => {
        // error-reporting: log-only — best-effort enrichment; the account's cap reads as unknown.
        console.warn('[performance-findings] daily cap unavailable:', error instanceof Error ? error.message : error);
        return null;
      }),
    ),
  );
  return computeFindings({
    report: input.report,
    followerRows: input.followerRows,
    accounts,
    bestTimes: new Map(accounts.map((a) => [a.id, bestTimesForAccount(posts, a, timezone, benchmark)])),
    caps: new Map(accounts.map((a, i) => [a.id, caps[i]])),
    timezone,
    previousWindow: previousWindowOf(input.from, input.to),
  });
}

