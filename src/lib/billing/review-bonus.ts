import { PLANS, millis, trialStatus } from './entitlements';

/**
 * The review bonus: a trial user who leaves an honest review gets
 * `REVIEW_BONUS_DAYS` more days of trial, once per account.
 *
 * The reward never depends on what the review says or how it rates Antwork:
 * the grant happens on submission (the in-app testimonial) or on the user's
 * own word that they left one (an external review site), before anyone reads
 * it. The copy says so ("good or bad").
 *
 * Where a review can go:
 *   - the in-app testimonial (`/testimonial`), always;
 *   - the external review sites in `REVIEW_BONUS_SITES`, a JSON array of
 *     `{"id": "<slug>", "name": "<shown name>", "url": "<review page>"}`.
 *     Unset or malformed, there are none and the card offers the testimonial
 *     only. Only sites whose rules allow a disclosed, rating-independent
 *     reward belong in it.
 *
 * The trial is a date on the user (`proTrialEndsAt`), never a Stripe
 * subscription, so the grant moves that date and nothing in Stripe: the
 * trial sweep, the emails and the banner all read it.
 *
 * Pure, so the route and its tests share it; the reads and the write are in
 * `review-bonus-server.ts`.
 */

export const REVIEW_BONUS_DAYS = 3;

/** The offer shows from this trial day on (day 1 is the first), so there has been time to form a view. */
export const REVIEW_BONUS_FROM_TRIAL_DAY = 3;

/** The in-app testimonial's site id, in events and on the record. */
export const TESTIMONIAL_SITE = 'testimonial';

/** The Firestore collection holding one record per granted bonus, keyed by user id. */
export const REVIEW_BONUSES_COLLECTION = 'review_bonuses';

/** The most a self-reported review link may be. */
export const REVIEW_LINK_MAX = 500;

const DAY = 86_400_000;

export interface ReviewSite {
  id: string;
  name: string;
  url: string;
}

let warnedFor: string | null = null;

/** The external review sites `raw` lists (default `process.env.REVIEW_BONUS_SITES`). */
export function reviewBonusSites(raw: string | undefined = process.env.REVIEW_BONUS_SITES): ReviewSite[] {
  if (!raw || !raw.trim()) return [];
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // error-reporting: log-only — a malformed setting means no external sites; warned once below.
    parsed = null;
  }
  const sites: ReviewSite[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(parsed) ? parsed : []) {
    const value = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const id = typeof value.id === 'string' ? value.id.trim() : '';
    const name = typeof value.name === 'string' ? value.name.trim() : '';
    const url = typeof value.url === 'string' ? value.url.trim() : '';
    if (!/^[a-z0-9_-]{1,40}$/.test(id) || id === TESTIMONIAL_SITE || seen.has(id) || !name || !isHttpsUrl(url)) continue;
    seen.add(id);
    sites.push({ id, name, url });
  }
  if (sites.length === 0 && warnedFor !== raw) {
    warnedFor = raw;
    console.warn('[billing] REVIEW_BONUS_SITES is set but lists no valid site; the review offer is the testimonial only');
  }
  return sites;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    // error-reporting: log-only — not a URL, so not a site.
    return false;
  }
}

/** A self-reported review link: an http(s) URL within `REVIEW_LINK_MAX`, or `null` for none. `undefined` when it is not one. */
export function parseReviewLink(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const link = value.trim();
  if (!link) return null;
  if (link.length > REVIEW_LINK_MAX) return undefined;
  try {
    const url = new URL(link);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    // error-reporting: log-only — the caller refuses it as an invalid link.
    return undefined;
  }
}

/** Why the bonus is not on offer, or `eligible`. */
export type ReviewBonusEligibility =
  | 'eligible'
  /** Not inside a no-card trial: paying, comped, lifetime, or the trial is over or never started. */
  | 'not_in_trial'
  /** Inside the trial, before `REVIEW_BONUS_FROM_TRIAL_DAY`. */
  | 'too_early'
  /** Nothing published yet, so nothing to review. */
  | 'no_published_post'
  /** Already granted: once per account. */
  | 'already_granted';

/** When the trial began: `proTrialStartedAt`, else `PLANS.trialDays` before its end. */
export function reviewTrialStartMs(user: Record<string, unknown>, endMs: number): number {
  return millis(user.proTrialStartedAt) ?? endMs - PLANS.trialDays * DAY;
}

/**
 * Whether this user may get the bonus now. `hasPublished` is the one fact
 * that needs a read beyond the user document, so the caller passes it (and
 * may skip that read when anything else already answers).
 */
export function reviewBonusEligibility(
  user: Record<string, unknown> | undefined,
  nowMs: number,
  hasPublished: boolean
): ReviewBonusEligibility {
  if (!user) return 'not_in_trial';
  if (millis(user.reviewBonusGrantedAt) !== null) return 'already_granted';
  // Only a stored end: the derived one (from the document's birth) is for
  // callers that know the user is on the plans model.
  const endMs = millis(user.proTrialEndsAt);
  if (endMs === null || trialStatus(user, nowMs) !== 'active') return 'not_in_trial';
  if (nowMs < reviewTrialStartMs(user, endMs) + (REVIEW_BONUS_FROM_TRIAL_DAY - 1) * DAY) return 'too_early';
  if (!hasPublished) return 'no_published_post';
  return 'eligible';
}

/** The end after the grant. */
export function extendedTrialEnd(endMs: number): number {
  return endMs + REVIEW_BONUS_DAYS * DAY;
}
