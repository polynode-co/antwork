/**
 * Threads code 24 / subcode 4279009, "The requested resource does not exist":
 * the container Threads was asked to publish is not there.
 *
 * The publisher waits for the container's status, publishes again after 5 s,
 * and then makes one fresh container. When Threads still answers 4279009 the
 * post fails on that attempt, with advice to publish it again: task retries,
 * each with its own container, only repeated the refusal and delayed the
 * failure. A transient error (5xx) keeps its retries.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn() }) }) }),
  getAdminStorage: jest.fn(),
}))
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: jest.fn() } }))

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised, isThreadsContainerNotReady } from '@/lib/platforms'
import { THREADS_CONTAINER_GONE_ADVICE } from '@/lib/platforms/common/error-parser'
import { publishToThreads } from '@/lib/platforms/threads/publisher'
import { failureKind } from '@/lib/posts/failure-kind'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const GONE_BODY =
  '{"error":{"message":"The requested resource does not exist","type":"OAuthException","code":24,"error_subcode":4279009,"is_transient":false,"error_user_title":"Media niet gevonden"}}'
const GONE = `Threads publish error (400): ${GONE_BODY}`

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const ROUTE = read('src/app/api/posts/publish/[platform]/route.ts')

describe("Threads' missing-container refusal", () => {
  it('is recognised, with advice to publish again, never blamed on media files', () => {
    expect(isThreadsContainerNotReady(GONE)).toBe(true)
    const parsed = parsePlatformError(new Error(GONE), 'threads')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.statusCode).toBe(400)
    expect(parsed.actionableAdvice).toBe(THREADS_CONTAINER_GONE_ADVICE)
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('media files')
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('automatically')
    expect(parsed.actionableAdvice).toContain('publish it again')
  })

  it('asks for another send, not a change to the post', () => {
    const parsed = parsePlatformError(new Error(GONE), 'threads')
    expect(failureKind('threads', parsed)).toBe('retry')
  })

  it('is permanent in the route: no exemption from the 4xx rule', () => {
    expect(ROUTE).not.toContain("isThreadsContainerNotReady(publishError.message)")
    expect(ROUTE).toMatch(/const isPermanentStatus =\s*parsed\.statusCode !== undefined && parsed\.statusCode >= 400 && parsed\.statusCode < 500/)
  })

  it('leaves a transient error retryable: a 5xx is not a permanent status', () => {
    const parsed = parsePlatformError(new Error('Threads publish error (503): {"error":{"message":"Service unavailable","code":2}}'), 'threads')
    expect(parsed.statusCode).toBe(503)
    expect(isThreadsContainerNotReady(parsed.errorMessage)).toBe(false)
  })

  it('only matches that subcode', () => {
    expect(isThreadsContainerNotReady('Threads publish error (400): {"error":{"code":100}}')).toBe(false)
  })
})

describe('publishToThreads on a missing container', () => {
  const account = { id: 'acc1', accountId: 'th-1', accountName: 'cafe', accessToken: 'tok' } as unknown as SocialAccount
  const post = { id: 'p1', content: { text: 'Morning pour', mediaUrls: [] } } as unknown as ScheduledPost
  let created: number
  let publishes: number
  let publishAnswers: Array<'gone' | 'ok'>

  beforeEach(() => {
    created = 0
    publishes = 0
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
      fn()
      return 0
    }) as unknown as typeof setTimeout)
    jest.spyOn(console, 'log').mockImplementation(() => {})
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(console, 'error').mockImplementation(() => {})
    type Answer = { ok: boolean; status: number; statusText?: string; json?: () => Promise<unknown>; text: () => Promise<string>; clone: () => Answer }
    const answer = (a: Omit<Answer, 'clone'>): Answer => {
      const res: Answer = { ...a, clone: () => res }
      return res
    }
    const json = (body: unknown) => answer({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) })
    global.fetch = jest.fn(async (url: string, init?: { method?: string }) => {
      if (url.endsWith('/th-1/threads') && init?.method === 'POST') return json({ id: `c${++created}` })
      if (url.endsWith('/threads_publish')) {
        publishes++
        if ((publishAnswers.shift() ?? 'gone') === 'ok') return json({ id: 'post-1' })
        return answer({ ok: false, status: 400, statusText: 'Bad Request', text: async () => GONE_BODY })
      }
      if (url.includes('fields=status')) return json({ status: 'FINISHED' })
      return json({ id: 'post-1', permalink: 'https://www.threads.net/@cafe/post/abc', shortcode: 'abc' })
    }) as unknown as typeof fetch
  })

  afterEach(() => jest.restoreAllMocks())

  it('makes one fresh container, then fails with the 4279009 error', async () => {
    publishAnswers = []
    await expect(publishToThreads(account, post)).rejects.toThrow(/4279009/)
    expect(created).toBe(2)
    // Two publishes per container: the first and the one 5 s later.
    expect(publishes).toBe(4)
  })

  it('publishes on the fresh container when Threads takes it', async () => {
    publishAnswers = ['gone', 'gone', 'ok']
    await expect(publishToThreads(account, post)).resolves.toMatchObject({ postId: 'post-1' })
    expect(created).toBe(2)
  })

  it('needs no fresh container when the 5 s re-publish goes through', async () => {
    publishAnswers = ['gone', 'ok']
    await expect(publishToThreads(account, post)).resolves.toMatchObject({ postId: 'post-1' })
    expect(created).toBe(1)
  })
})
