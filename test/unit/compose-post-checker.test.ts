/**
 * The composer's live check (`post-checker.ts`): debounced, never the same
 * state twice, and only the newest check's answer is handed to the page.
 */

import type { WireDraft } from '@/components/workspace/compose/draft-saver'
import { createPostChecker, type CheckAnswer } from '@/components/workspace/compose/post-checker'

const draft = (text: string, accountId = 'acc-x'): WireDraft => ({
  content: { text, mediaUrls: [] },
  accountId,
  scheduledFor: new Date(0).toISOString(),
})
const targets = (text: string, ...accounts: string[]) =>
  (accounts.length ? accounts : ['acc-x']).map((accountId) => ({ accountId, draft: draft(text, accountId) }))

const readiness = (count: number) => ({
  chars: { characterCount: count, characterLimit: 280 },
  mediaRequired: null,
  settingsRequired: null,
  platformMediaRules: null,
  derivedTitle: null,
  mentions: null,
  blocked: false,
})

function harness() {
  const timers: Array<{ run: () => void; ms: number; cleared: boolean }> = []
  const pending: Array<{ body: { workspaceId: string; drafts: WireDraft[] }; signal: AbortSignal; resolve: (r: Response) => void; reject: (e: unknown) => void }> = []
  const fetchImpl = jest.fn((_url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init.signal as AbortSignal
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      pending.push({ body: JSON.parse(String(init.body)), signal, resolve, reject })
    }),
  ) as unknown as typeof fetch
  const answers: CheckAnswer[][] = []
  const checker = createPostChecker({
    getToken: async () => 't',
    fetchImpl,
    setTimer: (run, ms) => {
      const timer = { run, ms, cleared: false }
      timers.push(timer)
      return timer
    },
    clearTimer: (handle) => { (handle as { cleared: boolean }).cleared = true },
    onAnswers: (list) => answers.push(list),
  })
  const fire = () => {
    for (const timer of timers.splice(0)) if (!timer.cleared) timer.run()
  }
  const flush = () => new Promise((r) => setTimeout(r, 0))
  const answer = (i: number, results: unknown[]) =>
    pending[i].resolve(new Response(JSON.stringify({ results }), { status: 200 }))
  return { checker, fetchImpl, timers, pending, answers, fire, flush, answer }
}

describe('post checker', () => {
  it('sends one check, 600 ms after the last change of a burst', async () => {
    const h = harness()
    h.checker.request('ws-1', targets('h'))
    h.checker.request('ws-1', targets('he'))
    h.checker.request('ws-1', targets('hel'))
    expect(h.timers.filter((t) => !t.cleared)).toHaveLength(1)
    expect(h.timers[2].ms).toBe(600)
    h.fire()
    await h.flush()
    expect(h.fetchImpl).toHaveBeenCalledTimes(1)
    expect(h.pending[0].body).toEqual({ workspaceId: 'ws-1', drafts: [draft('hel')] })
  })

  it('does not send a state it already sent, or one the page has an answer for', async () => {
    const h = harness()
    h.checker.request('ws-1', targets('a'))
    h.fire()
    await h.flush()
    // A re-render with the same state (a new array, same content).
    h.checker.request('ws-1', targets('a'))
    h.fire()
    await h.flush()
    expect(h.fetchImpl).toHaveBeenCalledTimes(1)
    // A draft save already answered this one.
    h.checker.request('ws-1', targets('ab'), { answered: true })
    h.fire()
    await h.flush()
    expect(h.fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('spares the check when a save answers the same state during the debounce', async () => {
    const h = harness()
    let saved = false
    h.checker.request('ws-1', targets('a'), { answered: () => saved })
    saved = true
    h.fire()
    await h.flush()
    expect(h.fetchImpl).not.toHaveBeenCalled()
  })

  it('drops the answer of a check overtaken by a newer state, and aborts it', async () => {
    const h = harness()
    h.checker.request('ws-1', targets('a'))
    h.fire()
    await h.flush()
    h.checker.request('ws-1', targets('ab'))
    expect(h.pending[0].signal.aborted).toBe(true)
    h.fire()
    await h.flush()
    h.answer(1, [{ accountId: 'acc-x', readiness: readiness(2), publish: null }])
    await h.flush()
    await h.flush()
    expect(h.answers).toHaveLength(1)
    expect(h.answers[0][0].draft.content.text).toBe('ab')
    expect(h.answers[0][0].readiness.chars.characterCount).toBe(2)
  })

  it('ignores an answer that lands after a newer state was asked for', async () => {
    const h = harness()
    const fetchImpl = jest.fn(async () =>
      new Response(JSON.stringify({ results: [{ accountId: 'acc-x', readiness: readiness(1), publish: null }] }), { status: 200 }),
    ) as unknown as typeof fetch
    const answers: CheckAnswer[][] = []
    let run: (() => void) | null = null
    const checker = createPostChecker({
      getToken: async () => 't',
      fetchImpl,
      setTimer: (r) => { run = r; return r },
      clearTimer: () => { run = null },
      onAnswers: (list) => answers.push(list),
    })
    checker.request('ws-1', targets('a'))
    ;(run as unknown as () => void)()
    // The user types before the response body is read.
    checker.request('ws-1', targets('ab'))
    await h.flush()
    await h.flush()
    expect(answers).toHaveLength(0)
  })

  it('maps each result to the draft it judged and skips accounts with no answer', async () => {
    const h = harness()
    h.checker.request('ws-1', targets('x', 'acc-a', 'acc-b'))
    h.fire()
    await h.flush()
    h.answer(0, [
      { accountId: 'acc-b', readiness: readiness(1), publish: { blockers: [], dailyCap: null, tiktokVideoChecked: false } },
      { accountId: 'acc-a', readiness: null, publish: null },
      { accountId: 'acc-zzz', readiness: readiness(1), publish: null },
    ])
    await h.flush()
    await h.flush()
    expect(h.answers).toHaveLength(1)
    expect(h.answers[0].map((a) => [a.accountId, a.draft.accountId])).toEqual([['acc-b', 'acc-b']])
    expect(h.answers[0][0].readiness.publish).toEqual({ blockers: [], dailyCap: null, tiktokVideoChecked: false })
  })

  it('lets the same state be asked again after a failed check', async () => {
    const h = harness()
    h.checker.request('ws-1', targets('a'))
    h.fire()
    await h.flush()
    h.pending[0].resolve(new Response('{}', { status: 429 }))
    await h.flush()
    await h.flush()
    h.checker.request('ws-1', targets('a'))
    h.fire()
    await h.flush()
    expect(h.fetchImpl).toHaveBeenCalledTimes(2)
    expect(h.answers).toHaveLength(0)
  })

  it('sends nothing with no account, and cancel stops a pending check', async () => {
    const h = harness()
    h.checker.request('ws-1', [{ accountId: undefined, draft: { ...draft('a'), accountId: undefined } }])
    expect(h.timers).toHaveLength(0)
    h.checker.request('ws-1', targets('a'))
    h.checker.cancel()
    h.fire()
    await h.flush()
    expect(h.fetchImpl).not.toHaveBeenCalled()
  })
})
