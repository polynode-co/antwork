import { REPOSITORY_URL } from '@/lib/repository'

/**
 * The public repository's star count, as the site shows it.
 *
 * Below `STAR_THRESHOLD` the GitHub buttons say "Star on GitHub" with no
 * number: a count of a handful reads as a warning, not proof. From the
 * threshold up they show the live count.
 *
 * Read on the server only, from GitHub's public REST API with no token, and
 * kept in Next's data cache for an hour (`revalidate: 3600`), so a page costs
 * at most one GitHub request an hour whatever its traffic. Nothing about it
 * reaches the browser except the number. Any failure (timeout, rate limit,
 * a non-200) falls back to no number.
 */
export const STAR_THRESHOLD = 50

const API_URL = REPOSITORY_URL.replace('https://github.com/', 'https://api.github.com/repos/')

/** The count to print, or `null` for "no number". */
export function shownStars(count: number | null): number | null {
  return count !== null && count >= STAR_THRESHOLD ? count : null
}

export async function getRepoStars(): Promise<number | null> {
  try {
    const res = await fetch(API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) return null
    const data = (await res.json()) as { stargazers_count?: unknown }
    return typeof data.stargazers_count === 'number' ? data.stargazers_count : null
  } catch (error) {
    // error-reporting: log-only — a third-party read; the buttons fall back to
    // "Star on GitHub" with no number.
    console.warn('[github-stars] could not read the star count', error)
    return null
  }
}

/** The number the site's GitHub buttons print, or `null`. */
export async function getShownStars(): Promise<number | null> {
  return shownStars(await getRepoStars())
}

/** 1234 → "1.2k", as GitHub writes it; below 1000 the plain number. */
export function formatStars(count: number): string {
  if (count < 1000) return String(count)
  const k = count / 1000
  return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`
}
