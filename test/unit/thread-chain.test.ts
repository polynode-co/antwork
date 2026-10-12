/**
 * Thread chains on X and Threads: one post, published as a sequence of
 * replies.
 *
 * Pinned here: the further parts are a per-account setting read for the bound
 * account only; each is held to its platform's limit (X's weighted count) and
 * the chain is capped; a reply that fails stops the chain without throwing,
 * because the first part is already live; the chain stops on a time budget
 * rather than risking a Cloud Run timeout that would re-publish the first
 * part; the Threads reply sends `reply_to_id` and publishes the container; and
 * the publishers and the publish route are wired the way the feature needs.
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
} from '@/lib/platforms/common/thread-chain'
import { publishThreadsReply } from '@/lib/platforms/threads/thread'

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

  it('is an X and Threads feature only', () => {
    expect(supportsThreadChain('x')).toBe(true)
    // Built, but off until the connect flow requests threads_manage_replies.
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
    // Threads chains are off until threads_manage_replies is requested.
    expect(threadPartsProblem('threads', ['y'.repeat(281)])).toEqual({ kind: 'unsupported' })
  })

  it(`caps a chain at ${THREAD_MAX_PARTS} parts, the post itself included`, () => {
    expect(threadPartsProblem('x', Array(THREAD_MAX_EXTRA_PARTS).fill('p'))).toBeNull()
    expect(threadPartsProblem('x', Array(THREAD_MAX_EXTRA_PARTS + 1).fill('p'))).toEqual({
      kind: 'too_many',
      max: THREAD_MAX_PARTS,
      count: THREAD_MAX_PARTS + 1,
    })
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

describe('a Threads reply', () => {
  it('creates a TEXT container with reply_to_id, waits for it, and publishes it', async () => {
    const calls: Array<{ url: string; body?: Record<string, unknown> }> = []
    const pages = [
      { id: 'container-1' }, // create
      { status: 'FINISHED' }, // status poll
      { id: 'reply-1' }, // publish
    ]
    let i = 0
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined })
      const body = pages[i++]
      return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as Response
    }) as unknown as typeof fetch

    const id = await publishThreadsReply({ accountId: 'TH1', accessToken: 'tok' }, 'Part two', 'post-1')

    expect(id).toBe('reply-1')
    expect(calls[0].url).toBe('https://graph.threads.net/v1.0/TH1/threads')
    expect(calls[0].body).toEqual({ access_token: 'tok', media_type: 'TEXT', text: 'Part two', reply_to_id: 'post-1' })
    expect(calls[1].url).toContain('container-1?fields=status')
    expect(calls[2].url).toBe('https://graph.threads.net/v1.0/TH1/threads_publish')
    expect(calls[2].body).toEqual({ creation_id: 'container-1', access_token: 'tok' })
  })

  it('throws the platform refusal, for the chain to record', async () => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
      text: async () => '{"error":{"message":"permission denied"}}',
    })) as unknown as typeof fetch
    await expect(
      publishThreadsReply({ accountId: 'TH1', accessToken: 'tok' }, 'Part two', 'post-1'),
    ).rejects.toThrow('Threads API error (403)')
  })
})

describe('wiring', () => {
  const x = read('src/lib/platforms/x/publisher.ts')
  const threads = read('src/lib/platforms/threads/publisher.ts')
  const route = read('src/app/api/posts/publish/[platform]/route.ts')

  it('refuses a bad chain before the first part, or any media, goes out', () => {
    for (const source of [x, threads]) {
      const refusal = source.indexOf('throw new PreflightRejectionError(threadPartsProblemMessage(')
      expect(refusal).toBeGreaterThan(-1)
      expect(refusal).toBeLessThan(source.indexOf('post.content.mediaUrls.length > 0'))
    }
  })

  it('posts X replies with reply.in_reply_to_tweet_id', () => {
    expect(x).toContain('reply: { in_reply_to_tweet_id: replyToId }')
  })

  it("keeps the first part's id as the post's id", () => {
    expect(x).toContain('return postId ? { postId, publishedUrl, ...(thread && { thread }) } : undefined;')
    expect(threads).toContain('return postId ? { postId, publishedUrl, ...(thread && { thread }) } : undefined;')
  })

  it('records the chain on the post and counts an incomplete one as a product event', () => {
    expect(route).toContain('...(result?.thread !== undefined && { thread: result.thread })')
    const incomplete = route.slice(route.indexOf('if (result?.thread?.failedPart !== undefined)'))
    expect(incomplete.slice(0, 400)).toContain('EVENTS.THREAD_CHAIN_INCOMPLETE')
    expect(incomplete.slice(0, 800)).not.toContain('reportServerError')
  })
})
