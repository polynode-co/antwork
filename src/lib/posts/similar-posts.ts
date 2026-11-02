import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'

/**
 * Near-duplicate posts on the same account, returned beside a new or edited
 * draft as `similarRecent`. Informational, never a refusal: the exact
 * `duplicate_post` refusal at publish stays as it is.
 *
 * Why: an agent can run list_posts or fetch_platform_posts before posting to
 * avoid duplicates, and X bills each platform read. Antwork already holds
 * fetch_platform_posts before posting "to avoid duplicates",
 * those posts, so it answers the question where the draft is made.
 *
 * Similarity is token-set Jaccard on normalized text: lower case, links and
 * punctuation dropped, words of two letters or more. Explainable (the share
 * of distinct words two posts have in common) and cheap. `SIMILAR_THRESHOLD`
 * is set by the cases in `test/unit/similar-posts.test.ts`: a reworded hook
 * on the same body matches; two posts sharing a template but not a topic do not.
 */
export const SIMILAR_THRESHOLD = 0.6
export const SIMILAR_WINDOW_DAYS = 30
const MIN_TOKENS = 4
const MAX_RESULTS = 3
const SCAN_LIMIT = 100

export interface SimilarPost {
  postId: string
  status: string
  /** When it went out, is due, or (a draft) was proposed for. */
  at: string | null
  /** 0..1, two decimals. */
  similarity: number
  /** The first 140 characters, so a person can tell which post it is. */
  excerpt: string
}

export function postTokens(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/www\.\S+/g, ' ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}#@]+/gu, ' ')
  const out = new Set<string>()
  for (const raw of cleaned.split(/\s+/)) {
    const t = raw.replace(/^[#@]+/, '')
    if (t.length >= 2) out.add(t)
  }
  return out
}

/** Share of distinct words the two texts have in common (Jaccard), 0..1. Pure. */
export function textSimilarity(a: string, b: string): number {
  const ta = postTokens(a)
  const tb = postTokens(b)
  if (!ta.size || !tb.size) return 0
  let common = 0
  for (const t of ta) if (tb.has(t)) common++
  const score = common / (ta.size + tb.size - common)
  // Very short posts ("gm", "new video up!") share words by accident: only an
  // identical one counts.
  if (Math.min(ta.size, tb.size) < MIN_TOKENS) return score === 1 ? 1 : 0
  return score
}

/** The near-duplicates of `text` among `candidates`, most similar first. Pure. */
export function rankSimilar(
  text: string,
  candidates: Array<{ id: string; text: string; status: string; at: string | null }>,
  threshold = SIMILAR_THRESHOLD,
): SimilarPost[] {
  return candidates
    .map((c) => ({ c, s: textSimilarity(text, c.text) }))
    .filter(({ s }) => s >= threshold)
    .sort((x, y) => y.s - x.s)
    .slice(0, MAX_RESULTS)
    .map(({ c, s }) => ({
      postId: c.id,
      status: c.status,
      at: c.at,
      similarity: Math.round(s * 100) / 100,
      excerpt: c.text.slice(0, 140),
    }))
}

/**
 * Antwork's posts on this account from the last 30 days (and those due in the
 * next 30) that read as near-duplicates of `text`. One query on the
 * `accountId + status + workspaceId + scheduledFor` index the daily cap uses,
 * at most 100 documents. Fails open to an empty list: a hint, never a gate.
 */
export async function findSimilarRecent(input: {
  workspaceId: string
  accountId: string
  text: string
  excludeId?: string
  /**
   * More posts to leave out: the drafts a composer send replaces. The send
   * writes a fresh post with the draft's text and deletes the draft only once
   * it answers, so without this every send from a draft matched itself
   * (2026-11-02).
   */
  excludeIds?: readonly string[]
  now?: number
}): Promise<SimilarPost[]> {
  const { workspaceId, accountId, text, excludeId } = input
  const excluded = new Set([...(input.excludeIds ?? []), ...(excludeId ? [excludeId] : [])])
  if (!text.trim() || postTokens(text).size === 0) return []
  const now = input.now ?? Date.now()
  const day = 24 * 60 * 60 * 1000
  try {
    const snap = await adminDb
      .collection('posts')
      .where('accountId', '==', accountId)
      .where('status', 'in', ['draft', 'scheduled', 'published', 'pending_approval'])
      .where('workspaceId', '==', workspaceId)
      .where('scheduledFor', '>=', Timestamp.fromMillis(now - SIMILAR_WINDOW_DAYS * day))
      .where('scheduledFor', '<=', Timestamp.fromMillis(now + SIMILAR_WINDOW_DAYS * day))
      .orderBy('scheduledFor', 'desc')
      .limit(SCAN_LIMIT)
      .get()
    const candidates: Array<{ id: string; text: string; status: string; at: string | null }> = []
    for (const doc of snap.docs) {
      if (excluded.has(doc.id)) continue
      const d = doc.data()
      if (d.deletedAt) continue
      const body = typeof d.content?.text === 'string' ? d.content.text : ''
      if (!body) continue
      const when = d.publishedAt ?? d.scheduledFor
      const at = when?.toDate?.() instanceof Date ? (when.toDate() as Date).toISOString() : null
      candidates.push({ id: doc.id, text: body, status: String(d.status ?? ''), at })
    }
    return rankSimilar(text, candidates)
  } catch (error) {
    // error-reporting: log-only — a hint the draft can do without; the save already happened.
    console.warn('[similar-posts] lookup failed', error instanceof Error ? error.message : error)
    return []
  }
}
