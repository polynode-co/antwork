/**
 * Recurring posts and the evergreen queue: the rules, with no I/O, so the
 * browser, the routes and the cron share one reading of them.
 *
 * Antwork writes no copy here. A repeat sends the same post again (or the next
 * of the versions the user wrote); the evergreen queue re-sends posts the user
 * marked, into the account's own empty posting slots. Every post either makes
 * goes through `createPosts` like any other, so the plan's post limit, the
 * account's caps, the 30-minute spacing and X/Threads' duplicate rule all
 * apply (`posting-guards.ts`): an occurrence the duplicate rule refuses is
 * skipped, never forced through.
 */

export type RepeatUnit = 'day' | 'week';

export interface RepeatRule {
  every: number;
  unit: RepeatUnit;
  /** ISO time after which no occurrence is made. */
  until?: string;
  /** How many more posts to make, the original not counted. */
  count?: number;
}

export type RecurrenceKind = 'repeat' | 'evergreen';
export type RecurrenceStatus = 'active' | 'paused' | 'ended';

/** Evergreen posts per account per week when the user sets none. */
export const DEFAULT_EVERGREEN_PER_WEEK = 3;
export const MAX_EVERGREEN_PER_WEEK = 21;
export const MAX_EVERY_DAYS = 365;
export const MAX_EVERY_WEEKS = 52;
export const MAX_REPEAT_COUNT = 100;
/** Alternate versions of the text, rotated per occurrence. */
export const MAX_VARIANTS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/**
 * Platforms a recurrence never sends to. TikTok: its rules make the user
 * confirm each post's settings (privacy, interactions, disclosure) themselves,
 * so a post Antwork makes on its own could never carry that consent.
 */
export const NO_RECURRENCE_PLATFORMS: ReadonlySet<string> = new Set(['tiktok']);

export function recurrenceAllowedOn(platform: string | null | undefined): boolean {
  return !!platform && !NO_RECURRENCE_PLATFORMS.has(platform);
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

/** Read a caller's `repeat` object. Accepts `every`, `unit` ("day(s)"/"week(s)"), `until`, `count`. */
export function parseRepeatRule(raw: unknown, now: Date = new Date()): ParseResult<RepeatRule> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: '`repeat` must be an object: {"every": 2, "unit": "week"}.' };
  }
  const r = raw as Record<string, unknown>;
  const unitRaw = typeof r.unit === 'string' ? r.unit.trim().toLowerCase().replace(/s$/, '') : '';
  if (unitRaw !== 'day' && unitRaw !== 'week') {
    return { ok: false, message: '`repeat.unit` must be "day" or "week".' };
  }
  const unit = unitRaw as RepeatUnit;
  const every = typeof r.every === 'number' ? r.every : Number(r.every);
  const max = unit === 'day' ? MAX_EVERY_DAYS : MAX_EVERY_WEEKS;
  if (!Number.isInteger(every) || every < 1 || every > max) {
    return { ok: false, message: `\`repeat.every\` must be a whole number from 1 to ${max} (${unit}s).` };
  }
  const rule: RepeatRule = { every, unit };
  if (r.until !== undefined && r.until !== null && r.until !== '') {
    const until = typeof r.until === 'string' ? new Date(r.until) : null;
    if (!until || Number.isNaN(until.getTime())) {
      return { ok: false, message: '`repeat.until` must be an ISO 8601 date or time.' };
    }
    if (until.getTime() <= now.getTime()) {
      return { ok: false, message: '`repeat.until` is in the past.' };
    }
    rule.until = until.toISOString();
  }
  if (r.count !== undefined && r.count !== null && r.count !== '') {
    const count = typeof r.count === 'number' ? r.count : Number(r.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_REPEAT_COUNT) {
      return { ok: false, message: `\`repeat.count\` must be a whole number from 1 to ${MAX_REPEAT_COUNT}.` };
    }
    rule.count = count;
  }
  return { ok: true, value: rule };
}

export function parseEvergreenPerWeek(raw: unknown): ParseResult<number> {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: DEFAULT_EVERGREEN_PER_WEEK };
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_EVERGREEN_PER_WEEK) {
    return { ok: false, message: `\`evergreen_per_week\` must be a whole number from 1 to ${MAX_EVERGREEN_PER_WEEK}.` };
  }
  return { ok: true, value: n };
}

/** Alternate versions: trimmed, non-empty, distinct, at most `MAX_VARIANTS`. */
export function parseVariants(raw: unknown): ParseResult<string[]> {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string')) {
    return { ok: false, message: '`variants` must be a list of texts.' };
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw as string[]) {
    const t = v.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  if (out.length > MAX_VARIANTS) return { ok: false, message: `At most ${MAX_VARIANTS} variants.` };
  return { ok: true, value: out };
}

export function intervalMs(rule: Pick<RepeatRule, 'every' | 'unit'>): number {
  return rule.every * (rule.unit === 'week' ? WEEK_MS : DAY_MS);
}

/**
 * The first occurrence after `anchor` (the source post's time) that is still
 * ahead of `now`: a repeat set on a post published weeks ago starts at the
 * next step of its rhythm, not with a burst of catch-up posts.
 */
export function firstOccurrence(anchor: Date, rule: RepeatRule, now: Date = new Date()): Date {
  const step = intervalMs(rule);
  let t = anchor.getTime() + step;
  if (t <= now.getTime()) {
    const behind = Math.floor((now.getTime() - t) / step) + 1;
    t += behind * step;
  }
  return new Date(t);
}

export function nextOccurrence(previous: Date, rule: RepeatRule): Date {
  return new Date(previous.getTime() + intervalMs(rule));
}

/** Whether a repeat that has made `made` posts, next due at `nextAt`, has run its course. */
export function repeatFinished(rule: RepeatRule, made: number, nextAt: Date): boolean {
  if (rule.count !== undefined && made >= rule.count) return true;
  if (rule.until !== undefined && nextAt.getTime() > new Date(rule.until).getTime()) return true;
  return false;
}

/** The text of occurrence `index` (0-based): the original, then each variant in turn. */
export function occurrenceText(text: string, variants: readonly string[] | undefined, index: number): string {
  const all = [text, ...(variants ?? [])].filter((t) => t.trim());
  if (all.length === 0) return text;
  return all[((index % all.length) + all.length) % all.length];
}

/**
 * The evergreen pace: the shortest time between two evergreen posts on one
 * account, so `perWeek` posts spread over the week instead of landing in the
 * first free slots.
 */
export function evergreenSpacingMs(perWeek: number): number {
  return Math.floor(WEEK_MS / Math.max(1, perWeek));
}

/** A one-line, human description: "every 2 weeks, 5 more times". Used by the web list and MCP answers. */
export function describeRepeat(rule: RepeatRule): string {
  const unit = rule.every === 1 ? rule.unit : `${rule.every} ${rule.unit}s`;
  const parts = [`every ${unit}`];
  if (rule.count !== undefined) parts.push(`${rule.count} time${rule.count === 1 ? '' : 's'}`);
  if (rule.until !== undefined) parts.push(`until ${rule.until.slice(0, 10)}`);
  return parts.join(', ');
}
