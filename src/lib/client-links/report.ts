import type { ScheduledPost, SocialAccount } from '@/types/database';
import { assemblePerformance, type PerformanceRow, type PlatformSummary } from '@/lib/metrics/performance-core';
import { kpiDeltas, MIN_POSTS_FOR_BEST, summariseKpis } from '@/lib/metrics/analytics-summary';
import { bestPosts } from '@/lib/metrics/analytics-overview';
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform';
import type { ReachBasis } from '@/lib/metrics/metric-model';

/**
 * The monthly client report (Agency): what went out on a workspace's accounts
 * in one calendar month, and what worked. Read by the client from their link
 * (`(public)/client/[token]/report`), downloaded as a CSV, and summed up in the
 * email on the 1st (`report-email.ts`).
 *
 * Pure: the posts and accounts come in already read (`report-data.ts`), and
 * every number is built by the analytics page's own engine
 * (`assemblePerformance`, `summariseKpis`, `kpiDeltas`, `bestPosts`), so the
 * report and the in-app Analytics page cannot disagree about the same posts.
 * Like the page, a post counts in the month it was PUBLISHED, with its
 * lifetime numbers as of its last read.
 *
 * Months are calendar months in the workspace's time zone, the zone its posts
 * are scheduled in, so a post at 23:30 on the 31st in Madrid is October's.
 */

/** `YYYY-MM`. */
export type MonthKey = string;

/** How many months back the picker offers, the current one included. */
export const REPORT_MONTHS = 12;
/**
 * In the first days of a month the report opens on the month before: on the
 * 2nd, two days of numbers say little, and the 1st's email points at the
 * month just closed. From the 4th it opens on the current month to date.
 */
export const DEFAULT_TO_PREVIOUS_UNTIL_DAY = 3;
/** Posts in the "Top posts" list. */
export const TOP_POSTS = 3;

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** The zone when the runtime knows it, UTC otherwise (an unknown zone would throw). */
export function safeTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return timeZone;
  } catch {
    // error-reporting: log-only — an unknown zone falls back to UTC
    return 'UTC';
  }
}

/** The wall clock in `timeZone` at `ms`, as its parts. */
function wallClock(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    weekday: 'short',
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday,
  };
}

/** How far `timeZone` is ahead of UTC at `ms`. */
function offsetMs(ms: number, timeZone: string): number {
  const w = wallClock(ms, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The instant a month starts in `timeZone`. `month` is 1-12 and may overflow into the next year. */
function monthStart(year: number, month: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, 1);
  const first = guess - offsetMs(guess, timeZone);
  // A zone whose offset changes between the guess and the answer (a DST
  // switch near midnight on the 1st) needs the second reading.
  const second = guess - offsetMs(first, timeZone);
  return new Date(second);
}

function keyOf(year: number, month: number): MonthKey {
  const d = new Date(Date.UTC(year, month - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function split(key: MonthKey): { year: number; month: number } {
  const [, y, m] = MONTH_KEY.exec(key) ?? [];
  return { year: Number(y), month: Number(m) };
}

/** The month `now` falls in, in `timeZone`. */
export function monthKeyAt(now: number, timeZone: string): MonthKey {
  const w = wallClock(now, safeTimeZone(timeZone));
  return keyOf(w.year, w.month);
}

export function previousMonthKey(key: MonthKey): MonthKey {
  const { year, month } = split(key);
  return keyOf(year, month - 1);
}

/** The month the report opens on with no `?month=`. See {@link DEFAULT_TO_PREVIOUS_UNTIL_DAY}. */
export function defaultReportMonth(now: number, timeZone: string): MonthKey {
  const tz = safeTimeZone(timeZone);
  const current = monthKeyAt(now, tz);
  return wallClock(now, tz).day <= DEFAULT_TO_PREVIOUS_UNTIL_DAY ? previousMonthKey(current) : current;
}

/** The months the picker offers, newest first: this one and the eleven before it. */
export function recentMonths(now: number, timeZone: string, count = REPORT_MONTHS): MonthKey[] {
  const out: MonthKey[] = [monthKeyAt(now, timeZone)];
  while (out.length < count) out.push(previousMonthKey(out[out.length - 1]));
  return out;
}

/** `?month=` as a month the picker offers, or null (absent, malformed, in the future or too old). */
export function parseReportMonth(raw: unknown, now: number, timeZone: string): MonthKey | null {
  if (typeof raw !== 'string' || !MONTH_KEY.test(raw)) return null;
  return recentMonths(now, timeZone).includes(raw) ? raw : null;
}

/** `[start, end)` of a month in `timeZone`. */
export function monthBounds(key: MonthKey, timeZone: string): { start: Date; end: Date } {
  const tz = safeTimeZone(timeZone);
  const { year, month } = split(key);
  return { start: monthStart(year, month, tz), end: monthStart(year, month + 1, tz) };
}

export interface ReportWindow {
  month: MonthKey;
  /** Inclusive start, exclusive end. `to` is `now` for the month in progress. */
  from: Date;
  to: Date;
  /** The same stretch of the month before: the whole month, or as many days as this one has had so far. */
  previousFrom: Date;
  previousTo: Date;
  /** The month is still running, so the numbers are month to date. */
  partial: boolean;
}

/**
 * The month's window and the one it is compared with. The month in progress
 * is compared with the same number of days of the month before, so the 15th
 * never reads as a collapse against a full month; a closed month with the
 * whole month before, capped at that month's end (31 October days against 30
 * September ones, not 1 October's first day).
 */
export function reportWindow(key: MonthKey, now: number, timeZone: string): ReportWindow {
  const { start, end } = monthBounds(key, timeZone);
  const previous = monthBounds(previousMonthKey(key), timeZone);
  const partial = now < end.getTime();
  const to = partial ? new Date(Math.max(now, start.getTime())) : end;
  const elapsed = to.getTime() - start.getTime();
  const previousTo = new Date(Math.min(previous.start.getTime() + elapsed, previous.end.getTime()));
  return { month: key, from: start, to, previousFrom: previous.start, previousTo, partial };
}

/* -------------------------------------------------------------------------- */
/* The report                                                                  */
/* -------------------------------------------------------------------------- */

export interface ReportViews {
  /** Summed over `networks` only. Null when no network measured any. */
  value: number | null;
  /** What `value` counts. The tile is labelled by it ("Views", "Impressions"). */
  basis: ReachBasis | null;
  /** The networks added into `value`. */
  networks: string[];
  /** Networks that count something else (LinkedIn impressions beside Instagram views), left out of `value`. */
  excluded: string[];
  /** Relative change, a 0-1 fraction. Only when the month before counted the same networks the same way. */
  change: number | null;
}

export interface ReportNetwork {
  platform: string;
  posts: number;
  /** The network's own reach-family total, null when it measured none. */
  value: number | null;
  basis: ReachBasis | null;
  /** Counts what the headline counts, so its bar is drawn against the others. */
  comparable: boolean;
  /** 0-1 of the largest comparable network; 0 when not comparable. */
  share: number;
}

export interface ReportTopPost {
  postId: string;
  platform: string;
  text: string;
  imageUrl: string | null;
  videoUrl: string | null;
  views: number | null;
  basis: ReachBasis | null;
  engagements: number | null;
}

export interface ReportBestDay {
  /** 0 = Sunday, as `Date.getDay()`, in the workspace's zone. */
  weekday: number;
  posts: number;
  /** Mean engagement rate of its posts, a percentage. */
  rate: number;
}

export interface ClientReport {
  window: ReportWindow;
  posts: { value: number; change: number | null };
  views: ReportViews;
  engagements: { value: number | null; change: number | null };
  bestDay: ReportBestDay | null;
  topPosts: ReportTopPost[];
  networks: ReportNetwork[];
  /** The month's rows, for the CSV. */
  rows: PerformanceRow[];
  /** Account id to its handle (or name), for the CSV's `account` column. */
  accountLabels: Record<string, string>;
}

const real = (s: PlatformSummary) => s.platform !== UNATTRIBUTED;
const reachOf = (s: PlatformSummary): number | null => s.totals.impressions ?? s.totals.reach ?? null;

/**
 * Views the way the Analytics page's reach tile adds them (`outcomeTiles`):
 * an impression, a view and a person reached are different quantities, so
 * only the networks sharing the measure with the largest total are added,
 * and the rest are named, never summed in.
 */
export function headlineViews(current: PlatformSummary[], previous: PlatformSummary[]): ReportViews {
  const groups = new Map<ReachBasis, { total: number; networks: string[] }>();
  for (const summary of current.filter(real)) {
    const value = reachOf(summary);
    if (value === null || !summary.reachBasis) continue;
    const group = groups.get(summary.reachBasis) ?? { total: 0, networks: [] };
    group.total += value;
    group.networks.push(summary.platform);
    groups.set(summary.reachBasis, group);
  }
  const ranked = [...groups.entries()].sort((a, b) => b[1].total - a[1].total);
  if (ranked.length === 0) return { value: null, basis: null, networks: [], excluded: [], change: null };

  const [basis, chosen] = ranked[0];
  const excluded = ranked.slice(1).flatMap(([, g]) => g.networks);

  // Like for like only: the same networks counting the same way last month.
  // A network that started or stopped posting moves the total for a reason
  // that is not the audience (the rule `kpiDeltas` applies to actions).
  const before = previous.filter((s) => real(s) && s.reachBasis === basis && reachOf(s) !== null);
  const sameNetworks =
    before.length === chosen.networks.length && before.every((s) => chosen.networks.includes(s.platform));
  const previousTotal = before.reduce((sum, s) => sum + (reachOf(s) as number), 0);
  const change = sameNetworks && previousTotal > 0 ? (chosen.total - previousTotal) / previousTotal : null;

  return { value: chosen.total, basis, networks: chosen.networks, excluded, change };
}

/** Each network's own total, biggest comparable first; bars only among those counting the headline's measure. */
export function networkBreakdown(summaries: PlatformSummary[], headline: ReachBasis | null): ReportNetwork[] {
  const list = summaries.filter(real).map((s) => {
    const value = reachOf(s);
    const basis = s.reachBasis ?? null;
    return { platform: s.platform, posts: s.postCount, value, basis, comparable: value !== null && basis !== null && basis === headline };
  });
  const max = Math.max(0, ...list.filter((n) => n.comparable).map((n) => n.value as number));
  return list
    .map((n) => ({ ...n, share: n.comparable && max > 0 ? (n.value as number) / max : 0 }))
    .sort((a, b) => Number(b.comparable) - Number(a.comparable) || (b.value ?? -1) - (a.value ?? -1) || b.posts - a.posts);
}

/**
 * The weekday whose posts drew the best mean engagement rate, in the
 * workspace's zone. A rate is comparable across networks where a count is
 * not, and the same floor as the Analytics heatmap's best slot applies
 * (`MIN_POSTS_FOR_BEST`): one lucky post is not a best day.
 */
export function bestDay(rows: PerformanceRow[], timeZone: string): ReportBestDay | null {
  const tz = safeTimeZone(timeZone);
  const days = new Map<number, { sum: number; posts: number }>();
  for (const row of rows) {
    if (!row.publishedAt || row.rate === null) continue;
    const weekday = wallClock(Date.parse(row.publishedAt), tz).weekday;
    const day = days.get(weekday) ?? { sum: 0, posts: 0 };
    day.sum += row.rate;
    day.posts += 1;
    days.set(weekday, day);
  }
  let best: ReportBestDay | null = null;
  for (const [weekday, day] of days) {
    if (day.posts < MIN_POSTS_FOR_BEST) continue;
    const rate = Math.round((day.sum / day.posts) * 10) / 10;
    if (!best || rate > best.rate || (rate === best.rate && day.posts > best.posts)) best = { weekday, posts: day.posts, rate };
  }
  return best;
}

function rowViews(row: PerformanceRow): { views: number | null; basis: ReachBasis | null } {
  for (const cell of [row.metrics.impressions, row.metrics.reach]) {
    if (cell?.state === 'measured' && typeof cell.value === 'number') return { views: cell.value, basis: cell.basis ?? null };
  }
  return { views: null, basis: null };
}

/**
 * The month's standout posts: the Analytics page's "best posts" (each
 * account's best on the metric that network is judged by, against its own
 * average, so a LinkedIn post never competes with a TikTok one on raw
 * numbers), then filled by engagement when there are fewer.
 */
export function topPosts(rows: PerformanceRow[], accounts: Array<{ id: string; platform: string }>, count = TOP_POSTS): ReportTopPost[] {
  const picked = bestPosts(rows, accounts, count).map((b) => b.row);
  const seen = new Set(picked.map((r) => `${r.postId}:${r.platform}`));
  const rest = rows
    .filter((r) => r.platform !== UNATTRIBUTED && !seen.has(`${r.postId}:${r.platform}`) && (r.engagement ?? 0) > 0)
    .sort((a, b) => (b.engagement ?? 0) - (a.engagement ?? 0));
  return [...picked, ...rest].slice(0, count).map((row) => ({
    postId: row.postId,
    platform: row.platform,
    text: row.text,
    imageUrl: row.imageUrl ?? null,
    videoUrl: row.videoUrl ?? null,
    ...rowViews(row),
    engagements: row.engagement,
  }));
}

const inRange = (post: ScheduledPost, from: Date, to: Date) => {
  const at = toMs(post.publishedAt);
  return at !== null && at >= from.getTime() && at < to.getTime();
};

function toMs(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  return null;
}

/**
 * The report for one month, from the workspace's published posts over both
 * windows (`reportWindow`) and its accounts.
 */
export function buildClientReport(
  posts: ScheduledPost[],
  accounts: SocialAccount[],
  input: { month: MonthKey; now: number; timeZone: string },
): ClientReport {
  const tz = safeTimeZone(input.timeZone);
  const window = reportWindow(input.month, input.now, tz);
  const current = assemblePerformance(
    posts.filter((p) => inRange(p, window.from, window.to)),
    accounts,
    { from: window.from, to: window.to },
  );
  const previous = assemblePerformance(
    posts.filter((p) => inRange(p, window.previousFrom, window.previousTo)),
    accounts,
    { from: window.previousFrom, to: window.previousTo },
  );

  const kpis = summariseKpis(current.platforms);
  const previousKpis = summariseKpis(previous.platforms);
  const deltas = kpiDeltas(kpis, previousKpis);
  const views = headlineViews(current.platforms, previous.platforms);
  const withPosts = accounts.filter((a) => current.rows.some((r) => r.accountId === a.id));

  return {
    window,
    posts: { value: kpis.posts, change: deltas.posts?.value ?? null },
    views,
    engagements: {
      value: kpis.engagements,
      change: deltas.engagements?.kind === 'percent' ? deltas.engagements.value : null,
    },
    bestDay: bestDay(current.rows, tz),
    topPosts: topPosts(current.rows, withPosts.map((a) => ({ id: a.id, platform: a.platform }))),
    networks: networkBreakdown(current.platforms, views.basis),
    rows: current.rows,
    accountLabels: Object.fromEntries(withPosts.map((a) => [a.id, a.accountHandle || a.accountName || a.id])),
  };
}
