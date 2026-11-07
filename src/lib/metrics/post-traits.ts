/**
 * What a post is, as the findings compare it: its platform, format, length,
 * hashtags and local slot. Pure and free of server imports, so the analytics
 * page computes the same traits in the browser that `get_performance` does.
 */
import { TIME_BANDS, lengthBucket } from './analytics-summary';
import type { PerformanceRow } from './performance-core';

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

/** Weekday name and hour of `iso` in `timeZone`. */
export function localSlot(iso: string | null, timeZone: string): { weekday: string | null; hour: number | null } {
  if (!iso) return { weekday: null, hour: null };
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return { weekday: null, hour: null };
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', hour: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value);
  return { weekday: parts.find((p) => p.type === 'weekday')?.value ?? null, hour: Number.isFinite(hour) ? hour : null };
}

const bandOf = (hour: number | null) => {
  if (hour === null) return null;
  const band = TIME_BANDS.find((b) => hour >= b.startHour && hour < b.endHour);
  return band ? `${String(band.startHour).padStart(2, '0')}:00-${String(band.endHour).padStart(2, '0')}:00` : null;
};

export function rankedPost(row: PerformanceRow, timeZone: string): RankedPost {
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

