/**
 * What brought followers, two ways, both pure and free of server imports so
 * `get_performance` (MCP and REST) and the analytics page compute the same
 * answer:
 *
 * - `followerGrowth`: per post, where the platform reports `follows` on the
 *   post itself (Instagram feed and stories, LinkedIn company pages,
 *   Pinterest). Exact, but most platforms do not report it.
 * - `growthDrivers`: per stretch between two follower counts, on every
 *   platform that reports a follower count. The daily snapshots
 *   (`account_metric_snapshots`, X weekly) give a gain per stretch; the posts
 *   published in it share the credit. It says what coincided with growth, not
 *   what caused it, and `basis` says so.
 *
 * Without them, "which posts bring followers" or a weekly growth report has
 * only the account's total change to go on.
 */
import { rankedPost, sharedTraits, type RankedPost, type SharedTrait } from './post-traits';
import type { PerformanceRow } from './performance-core';

/** Posts in each top list. */
const RANKED = 3;
/** Stretches between two counts an account needs before its posting/no-posting split means anything. */
export const MIN_GROWTH_INTERVALS = 5;

/**
 * Which posts brought followers. Per-post `follows` is reported by Instagram
 * (feed and stories, not Reels), LinkedIn company pages and Pinterest (not
 * video pins); `profileVisits` beside it where measured.
 */
export interface FollowerGrowth {
  /** Posts in the window whose `follows` was measured. */
  measuredPosts: number;
  /** Follows those posts brought, summed. */
  follows: number;
  /** Up to three posts that brought the most, each with at least one. */
  topPosts: Array<RankedPost & { follows: number; profileVisits: number | null }>;
  /** Traits most follow-bringing posts share and fewer of the rest do. */
  sharedTraits: SharedTrait[];
  /** Platforms with posts in the window that do not report follows per post. */
  notMeasuredOn: string[];
}

const measuredValue = (row: PerformanceRow, field: 'follows' | 'profileVisits'): number | null => {
  const cell = row.metrics?.[field];
  return cell && cell.state === 'measured' && typeof cell.value === 'number' ? cell.value : null;
};

export function followerGrowth(rows: PerformanceRow[], timeZone: string): FollowerGrowth {
  const measured = rows.filter((r) => measuredValue(r, 'follows') !== null);
  const asPost = (r: PerformanceRow) => ({
    ...rankedPost({ ...r, rate: r.rate ?? 0 }, timeZone),
    follows: measuredValue(r, 'follows') as number,
    profileVisits: measuredValue(r, 'profileVisits'),
  });
  const brought = measured
    .filter((r) => (measuredValue(r, 'follows') as number) > 0)
    .sort((a, b) => (measuredValue(b, 'follows') as number) - (measuredValue(a, 'follows') as number));
  const none = measured.filter((r) => measuredValue(r, 'follows') === 0);
  const measuredPlatforms = new Set(measured.map((r) => r.platform));
  return {
    measuredPosts: measured.length,
    follows: measured.reduce((n, r) => n + (measuredValue(r, 'follows') as number), 0),
    topPosts: brought.slice(0, RANKED).map(asPost),
    sharedTraits: brought.length >= 2 && none.length >= 2 ? sharedTraits(brought.map(asPost), none.map(asPost)) : [],
    notMeasuredOn: [...new Set(rows.map((r) => r.platform))].filter((p) => !measuredPlatforms.has(p)).sort(),
  };
}

/** `change` as a share of `start`, to one decimal of a percent. Null from zero, where a percent means nothing. */
export function followerChangePct(start: number, change: number): number | null {
  return start > 0 ? Math.round((change / start) * 1000) / 10 : null;
}

/** One follower count, as the follower table (MCP/REST) and the page's series both have it. */
export interface FollowerCount {
  accountId: string;
  date: string;
  followers: number | null;
  accountName?: string | null;
  platform?: string | null;
}

/** The stretch between two counts: what the account gained, and what it published in between. */
export interface GrowthInterval {
  /** The earlier count's day: posts from this day on count toward the stretch. */
  from: string;
  /** The later count's day, exclusive. */
  to: string;
  days: number;
  gain: number;
  /** `gain` per day, one decimal: X is counted weekly, so a stretch can span days. */
  perDay: number;
  posts: RankedPost[];
}

export interface AccountGrowthDays {
  accountId: string;
  accountName: string | null;
  platform: string | null;
  /** Stretches between two counts in the window. */
  intervals: number;
  /** Followers per day over the stretches with at least one post, and over those with none. */
  withPosts: { intervals: number; perDay: number | null };
  withoutPosts: { intervals: number; perDay: number | null };
  /** Up to three stretches with the most growth per day, each with at least one follower gained. */
  best: GrowthInterval[];
}

export interface GrowthDrivers {
  /** True when at least one account has `needed` stretches to compare. */
  enoughData: boolean;
  needed: number;
  accounts: AccountGrowthDays[];
  /** Traits the posts in each account's best stretches share and the posts in its weakest lack. */
  sharedTraits: SharedTrait[];
  basis: string;
}

const BASIS =
  'Follower counts are daily snapshots (X weekly). A stretch between two counts is credited to the posts published in it: this shows what coincided with growth, not proof of what caused it.';

const DAY_MS = 86_400_000;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const round1 = (n: number) => Math.round(n * 10) / 10;

function rate(intervals: Array<{ gain: number; days: number }>): number | null {
  const days = intervals.reduce((n, i) => n + i.days, 0);
  return days > 0 ? round1(intervals.reduce((n, i) => n + i.gain, 0) / days) : null;
}

/**
 * Growth per stretch between follower counts, for each account with counts,
 * and the traits shared by the posts in the best stretches.
 *
 * `counts` may hold any accounts and any order; `rows` are the window's
 * published posts. A post belongs to the stretch whose earlier count is on or
 * before its UTC day and whose later count is after it.
 */
export function growthDrivers(counts: FollowerCount[], rows: PerformanceRow[], timeZone: string): GrowthDrivers {
  const byAccount = new Map<string, FollowerCount[]>();
  for (const c of counts) {
    if (typeof c.followers !== 'number' || !c.accountId || !c.date) continue;
    byAccount.set(c.accountId, [...(byAccount.get(c.accountId) ?? []), c]);
  }

  const accounts: AccountGrowthDays[] = [];
  const topPosts: RankedPost[] = [];
  const bottomPosts: RankedPost[] = [];

  for (const [accountId, list] of byAccount) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const posts = rows.filter((r) => r.accountId === accountId && r.publishedAt);
    const intervals: GrowthInterval[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const from = sorted[i - 1].date;
      const to = sorted[i].date;
      const days = dayDiff(from, to);
      if (days <= 0) continue;
      const gain = (sorted[i].followers as number) - (sorted[i - 1].followers as number);
      const inside = posts
        .filter((r) => {
          const d = (r.publishedAt as string).slice(0, 10);
          return d >= from && d < to;
        })
        .map((r) => rankedPost({ ...r, rate: r.rate ?? 0 }, timeZone));
      intervals.push({ from, to, days, gain, perDay: round1(gain / days), posts: inside });
    }
    if (!intervals.length) continue;

    const latest = sorted[sorted.length - 1];
    const withPosts = intervals.filter((i) => i.posts.length > 0);
    const withoutPosts = intervals.filter((i) => i.posts.length === 0);
    accounts.push({
      accountId,
      accountName: latest.accountName ?? null,
      platform: latest.platform ?? null,
      intervals: intervals.length,
      withPosts: { intervals: withPosts.length, perDay: rate(withPosts) },
      withoutPosts: { intervals: withoutPosts.length, perDay: rate(withoutPosts) },
      best: [...intervals]
        .filter((i) => i.gain > 0)
        .sort((a, b) => b.perDay - a.perDay || b.gain - a.gain)
        .slice(0, RANKED),
    });

    // Per account, so a big account's stretches do not crowd out a small one's:
    // the top and bottom third of its stretches with posts.
    if (intervals.length >= MIN_GROWTH_INTERVALS && withPosts.length >= 3) {
      const ranked = [...withPosts].sort((a, b) => b.perDay - a.perDay);
      const third = Math.ceil(ranked.length / 3);
      topPosts.push(...ranked.slice(0, third).flatMap((i) => i.posts));
      bottomPosts.push(...ranked.slice(-third).flatMap((i) => i.posts));
    }
  }

  accounts.sort((a, b) => b.intervals - a.intervals);
  return {
    enoughData: accounts.some((a) => a.intervals >= MIN_GROWTH_INTERVALS),
    needed: MIN_GROWTH_INTERVALS,
    accounts,
    sharedTraits: topPosts.length >= 2 && bottomPosts.length >= 2 ? sharedTraits(topPosts, bottomPosts) : [],
    basis: BASIS,
  };
}
