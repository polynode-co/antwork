/**
 * The near-duplicate check behind `similarRecent` (`similar-posts.ts`).
 * These cases set SIMILAR_THRESHOLD: a reworded hook on the same body
 * matches; two posts sharing a template but not a topic do not.
 */
// A posts query answering a fixed list, whatever the filters.
let mockDocs: Array<{ id: string; data: () => Record<string, unknown> }> = []
jest.mock('@/lib/firebase-admin', () => {
  const query: Record<string, unknown> = {}
  for (const m of ['collection', 'where', 'orderBy', 'limit']) query[m] = () => query
  query.get = async () => ({ docs: mockDocs })
  return { adminDb: query }
})
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { fromMillis: (ms: number) => ms } }))

import {
  findExactDuplicate,
  findSimilarRecent,
  loadRecentPosts,
  normalizeForDuplicate,
  postTokens,
  rankSimilar,
  SIMILAR_THRESHOLD,
  textSimilarity,
  type RecentPost,
} from '@/lib/posts/similar-posts'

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

describe('findSimilarRecent', () => {
  const doc = (id: string, text: string, status = 'draft') => ({ id, data: () => ({ status, content: { text } }) })

  it('skips the drafts a send replaces', async () => {
    // 2026-11-02: publishing a draft from the composer warned that it read
    // like a recent post; the post was the draft being sent.
    mockDocs = [doc('new', BODY, 'scheduled'), doc('source-draft', BODY)]
    const found = await findSimilarRecent({
      workspaceId: 'ws', accountId: 'acc', text: BODY, excludeId: 'new', excludeIds: ['source-draft'],
    })
    expect(found).toEqual([])
  })

  it('still finds a real repeat', async () => {
    mockDocs = [doc('new', BODY, 'scheduled'), doc('source-draft', BODY), doc('last-week', BODY, 'published')]
    const found = await findSimilarRecent({
      workspaceId: 'ws', accountId: 'acc', text: BODY, excludeId: 'new', excludeIds: ['source-draft'],
    })
    expect(found.map((f) => f.postId)).toEqual(['last-week'])
  })
})

describe('normalizeForDuplicate', () => {
  it('trims, collapses whitespace and folds case, and nothing more', () => {
    expect(normalizeForDuplicate('  Big NEWS:\n\n  we   shipped. ')).toBe('big news: we shipped.')
    expect(normalizeForDuplicate('we shipped!')).not.toBe(normalizeForDuplicate('we shipped.'))
  })
})

describe('findExactDuplicate', () => {
  const NOW = Date.parse('2026-11-09T12:00:00Z')
  const post = (id: string, over: Partial<RecentPost> = {}): RecentPost => ({
    id, text: BODY, status: 'draft', at: null, media: [], createdAt: NOW - 86_400_000, ...over,
  })

  it('finds an unsent post with the same text and media, newest first', () => {
    const found = findExactDuplicate(`  ${BODY.toUpperCase()}  `, [], [
      post('older', { createdAt: NOW - 5 * 86_400_000 }),
      post('newer', { status: 'scheduled' }),
    ], NOW)
    expect(found?.id).toBe('newer')
  })

  it('ignores published posts, other text, other media and posts older than 30 days', () => {
    expect(findExactDuplicate(BODY, [], [
      post('pub', { status: 'published' }),
      post('edited', { text: `${BODY} Really.` }),
      post('media', { media: ['https://x/a.jpg'] }),
      post('old', { createdAt: NOW - 31 * 86_400_000 }),
    ], NOW)).toBeNull()
  })

  it('compares media as a set, and an empty text never matches', () => {
    const withMedia = post('m', { media: ['https://x/a.jpg', 'https://x/b.jpg'] })
    expect(findExactDuplicate(BODY, ['https://x/b.jpg', 'https://x/a.jpg'], [withMedia], NOW)?.id).toBe('m')
    expect(findExactDuplicate('   ', [], [post('blank', { text: ' ' })], NOW)).toBeNull()
  })
})

describe('loadRecentPosts', () => {
  it('reads text, status, sorted media and createdAt off each post, skipping deleted ones', async () => {
    mockDocs = [
      { id: 'a', data: () => ({ status: 'draft', content: { text: 'hi there', mediaUrls: ['z', 'a'] }, createdAt: { toMillis: () => 5 } }) },
      { id: 'gone', data: () => ({ status: 'draft', content: { text: 'x' }, deletedAt: 1 }) },
    ]
    expect(await loadRecentPosts({ workspaceId: 'ws', accountId: 'acc' })).toEqual([
      { id: 'a', text: 'hi there', status: 'draft', at: null, media: ['a', 'z'], createdAt: 5 },
    ])
  })
})

