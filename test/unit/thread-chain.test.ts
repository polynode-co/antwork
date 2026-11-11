/**
 * X thread chains (#2722): one post, published as a sequence of replies.
 * First written for #1700 (X and Threads), held in #1708, rebuilt for X.
 *
 * Pinned here: the further parts are a per-account setting read for the bound
 * account only; each is held to its platform's limit (X's weighted count) and
 * the chain is capped; a reply that fails stops the chain without throwing,
 * because the first part is already live; the chain stops on a time budget
 * rather than risking a Cloud Run timeout that would re-publish the first
 * part; a thread carries a link in at most one post; and the publisher and the
 * publish route are wired the way the feature needs.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  THREAD_MAX_EXTRA_PARTS,
  THREAD_MAX_PARTS,
  postReplyChain,
  supportsThreadChain,
  threadPartsFor,
  threadPartsProblem,
  threadPartsProblemMessage,
  threadHasLink,
  threadPostCount,
} from '@/lib/platforms/common/thread-chain'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

afterEach(() => {
  jest.restoreAllMocks()
})

describe('which posts are chains', () => {
  it('reads threadParts for the bound account only, trimmed, blanks dropped', () => {
    const metadata = {
      'acc-x': { threadParts: ['  Two  ', '', '   ', 'Three', 7] },
      other: { threadParts: ['Not mine'] },
    }
    expect(threadPartsFor(metadata, 'acc-x')).toEqual(['Two', 'Three'])
    expect(threadPartsFor(metadata, 'missing')).toEqual([])
    expect(threadPartsFor(undefined, 'acc-x')).toEqual([])
    expect(threadPartsFor({ 'acc-x': { threadParts: 'Two' } }, 'acc-x')).toEqual([])
  })

  it('is an X feature only, for now', () => {
    expect(supportsThreadChain('x')).toBe(true)
    expect(supportsThreadChain('threads')).toBe(false)
    expect(supportsThreadChain('linkedin')).toBe(false)
    expect(supportsThreadChain(undefined)).toBe(false)
  })
})

describe('what a valid chain is', () => {
  it('accepts no parts on any platform', () => {
    expect(threadPartsProblem('linkedin', [])).toBeNull()
  })

  it('refuses parts on a platform that cannot post them', () => {
    expect(threadPartsProblem('linkedin', ['Two'])).toEqual({ kind: 'unsupported' })
    expect(threadPartsProblem('threads', ['Two'])).toEqual({ kind: 'unsupported' })
  })

  it('counts X parts by weight, so a long link is not refused by its length', () => {
    const link = `https://example.com/${'a'.repeat(200)}`
    expect(threadPartsProblem('x', [`Read this ${link}`])).toBeNull()
  })

  it('names the part over the limit, numbered the way the author sees it', () => {
    const problem = threadPartsProblem('x', ['fine', 'y'.repeat(281)])
    expect(problem).toEqual({ kind: 'too_long', part: 3, count: 281, max: 280 })
    expect(threadPartsProblemMessage('x', problem!)).toBe(
      'Part 3 of the thread is 281 characters. X allows 280. Shorten it, then schedule it again.',
    )
  })

  it(`caps a chain at ${THREAD_MAX_PARTS} parts, the post itself included`, () => {
    expect(threadPartsProblem('x', Array(THREAD_MAX_EXTRA_PARTS).fill('p'))).toBeNull()
    expect(threadPartsProblem('x', Array(THREAD_MAX_EXTRA_PARTS + 1).fill('p'))).toEqual({
      kind: 'too_many',
      max: THREAD_MAX_PARTS,
      count: THREAD_MAX_PARTS + 1,
    })
  })

  it('takes a link in one post of the thread, and names the posts when there are more', () => {
    expect(threadPartsProblem('x', ['Two', 'More at example.com'], 'One')).toBeNull()
    expect(threadPartsProblem('x', ['Two'], 'One https://a.co/x')).toBeNull()
    const problem = threadPartsProblem('x', ['Two', 'See example.com'], 'Start at https://a.co/x')
    expect(problem).toEqual({ kind: 'links', parts: [1, 3] })
    expect(threadPartsProblemMessage('x', problem!)).toContain('Parts 1, 3 of the thread each carry a link')
  })
})

describe('what a chain costs', () => {
  it('is one X post per part, the post itself included', () => {
    const metadata = { a1: { threadParts: ['Two', 'Three'] } }
    expect(threadPostCount('x', metadata, 'a1')).toBe(3)
    expect(threadPostCount('x', {}, 'a1')).toBe(1)
    expect(threadPostCount('linkedin', metadata, 'a1')).toBe(1)
  })

  it('is a link post when any part carries a link', () => {
    expect(threadHasLink('One', ['Two', 'antwork.io'])).toBe(true)
    expect(threadHasLink('One', ['Two'])).toBe(false)
  })
})

describe('posting the replies', () => {
  it('replies to the previous part each time and keeps every id', async () => {
    const calls: Array<[string, string]> = []
    let n = 0
    const record = await postReplyChain(['two', 'three'], 'id-1', async (text, replyTo) => {
      calls.push([text, replyTo])
      return `id-${++n + 1}`
    })
    expect(calls).toEqual([['two', 'id-1'], ['three', 'id-2']])
    expect(record).toEqual({ total: 3, replyIds: ['id-2', 'id-3'] })
  })

  it('stops at the first refusal, keeps what went out, and never throws', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    const postReply = jest
      .fn()
      .mockResolvedValueOnce('id-2')
      .mockRejectedValueOnce(new Error('X API error (429): Too Many Requests'))
    const record = await postReplyChain(['two', 'three', 'four'], 'id-1', postReply)
    expect(postReply).toHaveBeenCalledTimes(2)
    expect(record).toEqual({
      total: 4,
      replyIds: ['id-2'],
      failedPart: 3,
      errorMessage: 'X API error (429): Too Many Requests',
    })
  })

  it('treats a reply with no id as a failure, so the next part is not orphaned', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    const record = await postReplyChain(['two', 'three'], 'id-1', async () => '')
    expect(record.failedPart).toBe(2)
    expect(record.replyIds).toEqual([])
  })

  it('stops once the publish has used its time budget', async () => {
    let clock = 0
    const postReply = jest.fn(async () => {
      clock += 400
      return `id-${clock}`
    })
    const record = await postReplyChain(['two', 'three', 'four'], 'id-1', postReply, {
      startedAt: 0,
      budgetMs: 500,
      now: () => clock,
    })
    expect(postReply).toHaveBeenCalledTimes(2)
    expect(record.failedPart).toBe(4)
    expect(record.replyIds).toEqual(['id-400', 'id-800'])
  })
})

describe('wiring', () => {
  const x = read('src/lib/platforms/x/publisher.ts')
  const route = read('src/app/api/posts/publish/[platform]/route.ts')

  it('refuses a bad chain before the first part, or any media, goes out', () => {
    const refusal = x.indexOf('throw new PreflightRejectionError(threadPartsProblemMessage(')
    expect(refusal).toBeGreaterThan(-1)
    expect(refusal).toBeLessThan(x.indexOf('const mediaIds'))
  })

  it('posts X replies with reply.in_reply_to_tweet_id', () => {
    expect(x).toContain('reply: { in_reply_to_tweet_id: replyToId }')
  })

  it("keeps the first part's id as the post's id", () => {
    expect(x).toContain('return postId ? { postId, publishedUrl, ...(thread && { thread }) } : undefined;')
  })

  it('records the chain on the post and counts an incomplete one as a product event', () => {
    expect(route).toContain('...(result?.thread !== undefined && { thread: result.thread })')
    const incomplete = route.slice(route.indexOf('if (result?.thread?.failedPart !== undefined)'))
    expect(incomplete.slice(0, 400)).toContain('EVENTS.THREAD_CHAIN_INCOMPLETE')
    expect(incomplete.slice(0, 800)).not.toContain('reportServerError')
  })
})
