import {
  RECENT_POSTS_MAX,
  RECENT_POSTS_MIN,
  draftPromptUrl,
  engagementScore,
  pickDraftTarget,
  promptExcerpt,
  rankRecentPosts,
  selectRecentPosts,
  type RecentPost,
} from '@/lib/home/recent-posts'

const NOW = new Date('2026-10-13T12:00:00Z').getTime()
const DAY = 86_400_000
const post = (daysAgo: number, extra: Partial<RecentPost> = {}): RecentPost => ({
  platformPostId: `p${daysAgo}-${Math.random()}`,
  text: `post ${daysAgo}`,
  publishedAt: new Date(NOW - daysAgo * DAY).toISOString(),
  ...extra,
})

describe('selectRecentPosts', () => {
  it('keeps everything inside 90 days, newest first', () => {
    const picked = selectRecentPosts([post(80), post(1), ...Array.from({ length: 20 }, (_, i) => post(10 + i))], NOW)
    expect(picked).toHaveLength(22)
    expect(picked[0].text).toBe('post 1')
  })

  it('tops up to the 15 most recent when the window holds fewer', () => {
    const picked = selectRecentPosts([post(2), ...Array.from({ length: 30 }, (_, i) => post(200 + i))], NOW)
    expect(picked).toHaveLength(RECENT_POSTS_MIN)
    expect(picked[0].text).toBe('post 2')
    expect(picked[RECENT_POSTS_MIN - 1].text).toBe('post 213')
  })

  it('keeps old posts when an account has gone quiet', () => {
    expect(selectRecentPosts([post(400), post(500)], NOW)).toHaveLength(2)
  })

  it('never keeps more than the cap', () => {
    expect(selectRecentPosts(Array.from({ length: 80 }, (_, i) => post(i)), NOW)).toHaveLength(RECENT_POSTS_MAX)
  })

  it('returns nothing for an account with no posts, and drops undated ones', () => {
    expect(selectRecentPosts([], NOW)).toEqual([])
    expect(selectRecentPosts([{ ...post(1), publishedAt: 'not a date' }], NOW)).toEqual([])
  })
})

describe('ranking', () => {
  it('weighs shares over comments over likes, and views lightly', () => {
    expect(engagementScore({ likes: 1, comments: 1, shares: 1, views: 100 })).toBe(7)
    expect(engagementScore({})).toBe(0)
  })

  it('puts the best first and breaks ties by recency', () => {
    const ranked = rankRecentPosts([post(5, { likes: 3 }), post(1, { likes: 3 }), post(9, { likes: 50 }), post(2)])
    expect(ranked.map(p => p.text)).toEqual(['post 9', 'post 1', 'post 5'])
  })
})

describe('draft target', () => {
  const client = (clientName: string, lastActiveAt: string | null) => ({ clientName, lastActiveAt })

  it('opens Compose without a client that takes a prompt', () => {
    expect(pickDraftTarget(null)).toBe('compose')
    expect(pickDraftTarget([])).toBe('compose')
    expect(pickDraftTarget([client('Cursor', null), client('Claude Code', null)])).toBe('compose')
  })

  it('prefers the most recently active client', () => {
    expect(
      pickDraftTarget([client('claude-ai', '2026-10-01T00:00:00Z'), client('ChatGPT', '2026-10-12T00:00:00Z')])
    ).toBe('chatgpt')
    expect(pickDraftTarget([client('Claude', '2026-10-12T00:00:00Z'), client('ChatGPT', null)])).toBe('claude')
  })

  it('builds each AI entry point with the prompt encoded', () => {
    expect(draftPromptUrl('claude', 'a & b')).toBe('https://claude.ai/new?q=a%20%26%20b')
    expect(draftPromptUrl('chatgpt', 'x')).toBe('https://chatgpt.com/?q=x')
    expect(draftPromptUrl('compose', 'x')).toBeNull()
  })
})

describe('promptExcerpt', () => {
  it('flattens whitespace and cuts on a code point', () => {
    expect(promptExcerpt('one\n\ntwo   three')).toBe('one two three')
    const cut = promptExcerpt('𝗪'.repeat(200), 10)
    expect(Array.from(cut)).toHaveLength(10)
    expect(cut.endsWith('…')).toBe(true)
    expect(cut).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  })
})
