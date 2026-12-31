/**
 * The composer's draft save queue (`draft-saver.ts`): newest state wins per
 * post, an in-flight save is never overtaken, failures retry with backoff and
 * are kept until the browser is back online.
 */

jest.mock('@/lib/error-reporting', () => ({
  reportHandledError: jest.fn(),
  isNetworkFailure: jest.fn(() => false),
  unattendedReason: jest.fn(() => null),
}))
jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))

import {
  createDraftSaver,
  toWireDraft,
  type DraftSaveRequest,
  type DraftSaverStatus,
} from '@/components/workspace/compose/draft-saver'

type Call = { method: string; body: Record<string, unknown>; resolve: (res: Response) => void; reject: (e: Error) => void }

function harness(opts: { background?: number[]; interactive?: number[] } = {}) {
  const calls: Call[] = []
  const sleeps: Array<{ ms: number; done: () => void }> = []
  const statuses: DraftSaverStatus[] = []
  const published: DraftSaveRequest[] = []
  const fetchImpl = jest.fn((_url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      calls.push({ method: String(init.method), body: JSON.parse(String(init.body)), resolve, reject })
    }),
  ) as unknown as typeof fetch
  const saver = createDraftSaver({
    getToken: async () => 'tok',
    fetchImpl,
    sleep: (ms, signal) =>
      new Promise<void>((resolve) => {
        sleeps.push({ ms, done: resolve })
        signal.addEventListener('abort', () => resolve(), { once: true })
      }),
    backgroundDelays: opts.background ?? [10, 20],
    interactiveDelays: opts.interactive ?? [5],
    onStatus: (s) => statuses.push(s),
    onAlreadyPublished: (req) => published.push(req),
  })
  return { saver, calls, sleeps, statuses, published }
}

const flush = () => new Promise((r) => setTimeout(r, 0))
const ok = (postId: string, created = false) =>
  new Response(JSON.stringify({ postId, created, readiness: null }), { status: 200 })
const update = (text: string, postId = 'p1'): DraftSaveRequest => ({
  kind: 'update',
  postId,
  draft: { content: { text, mediaUrls: [] }, scheduledFor: '2026-11-02T10:00:00.000Z' },
})

describe('draft saver', () => {
  it('sends a burst of edits as the in-flight save plus only the newest one', async () => {
    const { saver, calls } = harness()
    const a = saver.save(update('a'))
    await flush()
    const b = saver.save(update('ab'))
    const c = saver.save(update('abc'))
    await flush()
    expect(calls).toHaveLength(1) // 'a' in flight; 'ab' replaced by 'abc', never sent
    calls[0].resolve(ok('p1'))
    await flush()
    expect(calls).toHaveLength(2)
    expect(calls[1].body).toMatchObject({ postId: 'p1', draft: { content: { text: 'abc' } } })
    calls[1].resolve(ok('p1'))
    const [ra, rb, rc] = await Promise.all([a, b, c])
    expect(ra).toMatchObject({ ok: true, postId: 'p1' })
    // The superseded save's caller gets the answer for the state that contains it.
    expect(rb).toBe(rc)
    expect(calls).toHaveLength(2)
  })

  it('keeps posts independent: one post waiting does not hold another', async () => {
    const { saver, calls } = harness()
    void saver.save(update('a', 'p1'))
    void saver.save(update('b', 'p2'))
    await flush()
    expect(calls.map((c) => c.body.postId)).toEqual(['p1', 'p2'])
  })

  it('creates with POST and the request id, updates with PUT', async () => {
    const { saver, calls } = harness()
    void saver.save({ kind: 'create', workspaceId: 'ws-1', requestId: 'req-1', draft: update('x').draft })
    void saver.save(update('y'))
    await flush()
    expect(calls[0]).toMatchObject({ method: 'POST', body: { workspaceId: 'ws-1', requestId: 'req-1' } })
    expect(calls[1]).toMatchObject({ method: 'PUT', body: { postId: 'p1' } })
  })

  it('retries a network failure with backoff, then succeeds', async () => {
    const { saver, calls, sleeps, statuses } = harness()
    const result = saver.save(update('a'))
    await flush()
    calls[0].reject(new TypeError('Failed to fetch'))
    await flush()
    expect(sleeps.map((s) => s.ms)).toEqual([10])
    expect(statuses).toContain('retrying')
    sleeps[0].done()
    await flush()
    expect(calls).toHaveLength(2)
    calls[1].resolve(ok('p1'))
    expect(await result).toMatchObject({ ok: true })
    expect(statuses[statuses.length - 1]).toBe('saved')
  })

  it('retries 5xx and 429, but not a refusal', async () => {
    const { saver, calls, sleeps } = harness()
    const first = saver.save(update('a'))
    await flush()
    calls[0].resolve(new Response('{}', { status: 503 }))
    await flush()
    sleeps[0].done()
    await flush()
    calls[1].resolve(new Response('{}', { status: 429 }))
    await flush()
    sleeps[1].done()
    await flush()
    calls[2].resolve(ok('p1'))
    expect(await first).toMatchObject({ ok: true })

    const refused = saver.save(update('b', 'p2'))
    await flush()
    calls[3].resolve(new Response(JSON.stringify({ error: 'no', code: 'post_not_draft' }), { status: 409 }))
    const r = await refused
    expect(r).toMatchObject({ ok: false, reason: 'refused' })
    expect(calls).toHaveLength(4)
  })

  it('says once that a post already published, and sends no more saves of it (#519)', async () => {
    const { saver, calls, sleeps, published } = harness()
    const first = saver.save(update('a'))
    await flush()
    const queued = saver.save(update('ab'))
    calls[0].resolve(new Response(JSON.stringify({ error: 'no', code: 'post_already_published' }), { status: 409 }))
    expect(await first).toMatchObject({ ok: false, reason: 'refused', error: { code: 'post_already_published' } })
    expect(await queued).toBe(await first)
    expect(await saver.save(update('abc'), { interactive: true })).toBe(await first)
    saver.retryFailed()
    await flush()
    expect(calls).toHaveLength(1)
    expect(sleeps).toHaveLength(0)
    expect(published).toEqual([update('a')])
    expect(saver.hasUnsaved()).toBe(false)

    // Another post is still saved.
    const other = saver.save(update('b', 'p2'))
    await flush()
    calls[1].resolve(ok('p2'))
    expect(await other).toMatchObject({ ok: true })
  })

  it('keeps sending a post refused for another reason', async () => {
    const { saver, calls, published } = harness()
    const first = saver.save(update('a'))
    await flush()
    calls[0].resolve(new Response(JSON.stringify({ error: 'no', code: 'post_not_draft' }), { status: 409 }))
    await first
    void saver.save(update('ab'))
    await flush()
    expect(calls).toHaveLength(2)
    expect(published).toEqual([])
  })

  it('answers gone for a post deleted under the composer', async () => {
    const { saver, calls } = harness()
    const r = saver.save(update('a'))
    await flush()
    calls[0].resolve(new Response(JSON.stringify({ code: 'post_not_found' }), { status: 404 }))
    expect(await r).toMatchObject({ ok: false, reason: 'gone' })
  })

  it('a newer save during the backoff goes at once, in place of the failed one', async () => {
    const { saver, calls, sleeps } = harness()
    const old = saver.save(update('old'))
    await flush()
    calls[0].reject(new TypeError('offline'))
    await flush()
    expect(sleeps).toHaveLength(1)
    const fresh = saver.save(update('new'))
    await flush()
    expect(calls).toHaveLength(2)
    expect(calls[1].body).toMatchObject({ draft: { content: { text: 'new' } } })
    calls[1].resolve(ok('p1'))
    expect(await old).toBe(await fresh)
  })

  it('keeps a save that ran out of retries, reports unsaved work, and resends it when online', async () => {
    const { saver, calls, sleeps, statuses } = harness({ background: [10] })
    const r = saver.save(update('typed text'))
    await flush()
    calls[0].reject(new TypeError('offline'))
    await flush()
    sleeps[0].done()
    await flush()
    calls[1].reject(new TypeError('offline'))
    const failed = await r
    expect(failed).toMatchObject({ ok: false, reason: 'unavailable' })
    // The network error itself, so reportClientFailure counts it instead of filing it.
    expect(!failed.ok && failed.error).toBeInstanceOf(TypeError)
    expect(statuses[statuses.length - 1]).toBe('failed')
    expect(saver.hasUnsaved()).toBe(true)

    saver.retryFailed()
    await flush()
    expect(calls).toHaveLength(3)
    expect(calls[2].body).toMatchObject({ draft: { content: { text: 'typed text' } } })
    calls[2].resolve(ok('p1'))
    await flush()
    expect(saver.hasUnsaved()).toBe(false)
    expect(statuses[statuses.length - 1]).toBe('saved')
  })

  it('a clicked save gives up sooner than a silent one', async () => {
    const { saver, calls, sleeps } = harness({ background: [10, 20, 40], interactive: [5] })
    const r = saver.save(update('a'), { interactive: true })
    await flush()
    calls[0].reject(new TypeError('offline'))
    await flush()
    sleeps[0].done()
    await flush()
    calls[1].reject(new TypeError('offline'))
    expect(await r).toMatchObject({ ok: false, reason: 'unavailable' })
    expect(sleeps.map((s) => s.ms)).toEqual([5])
  })

  it('toWireDraft sends the time as ISO and drops an empty account', () => {
    expect(
      toWireDraft({
        content: { text: 't', mediaUrls: [] },
        accountId: undefined,
        scheduledFor: new Date('2026-11-02T10:00:00Z'),
      }),
    ).toEqual({ content: { text: 't', mediaUrls: [] }, scheduledFor: '2026-11-02T10:00:00.000Z' })
  })
})
