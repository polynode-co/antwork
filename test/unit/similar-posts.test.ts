/**
 * The near-duplicate check behind `similarRecent` (`similar-posts.ts`).
 * These cases set SIMILAR_THRESHOLD: a reworded hook on the same body
 * matches; two posts sharing a template but not a topic do not.
 */
import { postTokens, rankSimilar, SIMILAR_THRESHOLD, textSimilarity } from '@/lib/posts/similar-posts'

const BODY = 'We shipped scheduled reposts today: pick an old post, choose a time, and Antwork sends it again with fresh hashtags.'

describe('textSimilarity', () => {
  it('matches the same body under a reworded hook', () => {
    expect(textSimilarity(`Big news! ${BODY}`, `Shipping update. ${BODY} https://antwork.io/changelog`)).toBeGreaterThanOrEqual(SIMILAR_THRESHOLD)
  })

  it('matches a light edit: punctuation, case, a word swapped', () => {
    const edited = BODY.toUpperCase().replace('today', 'this morning').replace(/[,:]/g, '')
    expect(textSimilarity(BODY, edited)).toBeGreaterThanOrEqual(SIMILAR_THRESHOLD)
  })

  it('does not match two posts that share a template but not a topic', () => {
    const a = 'Tip of the day: batch your content on Mondays so the week runs itself. #productivity #creators'
    const b = 'Tip of the day: answer every comment within an hour, the algorithm notices. #productivity #creators'
    expect(textSimilarity(a, b)).toBeLessThan(SIMILAR_THRESHOLD)
  })

  it('does not match short posts by accident, only identical ones', () => {
    expect(textSimilarity('new video up!', 'new photo up!')).toBe(0)
    expect(textSimilarity('GM builders', 'gm builders')).toBe(1)
  })

  it('ignores links and hashtag signs, keeps the words', () => {
    expect([...postTokens('Read it: https://x.com/a/b #AI @antwork')]).toEqual(['read', 'it', 'ai', 'antwork'])
  })
})

describe('rankSimilar', () => {
  it('keeps at most three, most similar first, with an excerpt', () => {
    const near = (id: string, extra: string) => ({ id, text: `${BODY} ${extra}`.trim(), status: 'published', at: '2026-10-20T10:00:00.000Z' })
    const ranked = rankSimilar(BODY, [
      near('a', 'one two three four five'),
      near('b', ''),
      near('c', 'one'),
      near('d', 'one two'),
      { id: 'other', text: 'Completely different post about pricing pages and churn.', status: 'draft', at: null },
    ])
    expect(ranked.map((r) => r.postId)).toEqual(['b', 'c', 'd'])
    expect(ranked[0]).toMatchObject({ similarity: 1, status: 'published', excerpt: BODY.slice(0, 140) })
  })
})
