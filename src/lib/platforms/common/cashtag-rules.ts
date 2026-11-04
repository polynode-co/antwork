/**
 * X refuses a post with more than one cashtag ($SYMBOL) with a 403: "Posts are
 * limited to a maximum of one cashtag" (prd, 2026-11-04). Caught when the post
 * is written or scheduled, not when it fails at its publish time.
 */

const CASHTAG_LIMITS: Record<string, number> = { x: 1, twitter: 1 };

/**
 * The distinct `$SYMBOL`s in the text, in the shape twitter-text links: one to
 * six letters, an optional `.xx`/`_xx` suffix, not part of a word. `$5` and
 * `US$` are money, not cashtags.
 */
export function findCashtags(text: string | null | undefined): string[] {
  const found = (text ?? '').match(/(?<![\p{L}\p{N}_$])\$[A-Za-z]{1,6}(?:[._][A-Za-z]{1,2})?(?![\p{L}\p{N}_])/gu) ?? [];
  return [...new Set(found.map((tag) => tag.toUpperCase()))];
}

export interface CashtagLimitProblem {
  limit: number;
  count: number;
}

/** Null when the platform accepts this many cashtags. */
export function cashtagLimitProblem(platform: string, text: string | null | undefined): CashtagLimitProblem | null {
  const limit = CASHTAG_LIMITS[(platform || '').toLowerCase()];
  if (!limit) return null;
  const count = findCashtags(text).length;
  return count > limit ? { limit, count } : null;
}

export function cashtagLimitMessage(problem: CashtagLimitProblem): string {
  return `X allows ${problem.limit} cashtag ($SYMBOL) per post and this one has ${problem.count}. Remove ${problem.count - problem.limit}.`;
}
