/**
 * The validation bar shows the server's newest answer that applies to the
 * post on screen (`server-readiness.ts`): from a draft save or the live check,
 * exactly, or with only the text moved (then only the verdicts that do not
 * read the text). The save queue hands every landed save to the page.
 */

jest.mock('@/lib/error-reporting', () => ({
  reportHandledError: jest.fn(),
  isNetworkFailure: jest.fn(() => false),
  unattendedReason: jest.fn(() => null),
}))
jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))

import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import { createDraftSaver, type DraftSaveRequest, type WireDraft } from '@/components/workspace/compose/draft-saver'
import {
  liveReadiness,
  readinessState,
  recordAnswer,
  recordSavedReadiness,
  type AnswerBook,
  type ServerReadiness,
} from '@/components/workspace/compose/server-readiness'
import { publishVerdictView } from '@/components/workspace/compose/publish-verdict-view'

const readiness = (overLimit: boolean): DraftAssessment => ({
  chars: {
    characterCount: overLimit ? 300 : 10,
    characterLimit: 280,
    ...(overLimit ? { overLimit: true as const } : {}),
  },
  mediaRequired: null,
  settingsRequired: null,
  platformMediaRules: null,
  derivedTitle: null,
  mentions: null,
  blocked: false,
})

const draft = (
  text: string,
  mediaUrls: string[] = [],
  scheduledFor = '2026-11-02T10:00:00.000Z',
  platformMetadata?: Record<string, unknown>,
): WireDraft => ({
  content: { text, mediaUrls },
  accountId: 'acc-x',
  scheduledFor,
  ...(platformMetadata ? { platformMetadata } : {}),
})
const update = (d: WireDraft, postId = 'p1'): DraftSaveRequest => ({ kind: 'update', postId, draft: d })
const target = (d: WireDraft) => ({ accountId: d.accountId, draft: d })

describe('server readiness', () => {
  it("applies to the account while its post is the one the answer judged", () => {
    const book = recordSavedReadiness({}, update(draft('hello')), {
      ok: true, postId: 'p1', created: false, readiness: readiness(false), publish: null,
    })
    // The time is not part of the state: it moves without changing a verdict.
    const live = liveReadiness(book, [target(draft('hello', [], '2030-01-01T00:00:00.000Z'))])
    expect(live['acc-x']).toEqual({ ...readiness(false), publish: null, textCurrent: true })
  })

  it('keeps the non-text verdicts while only the text moved, without the text ones', () => {
    const publish: PublishVerdict = {
      blockers: [{ code: 'text_required' }, { code: 'tiktok_branded_not_private' }],
      dailyCap: { limit: 15, windowHours: 24, tier: 'free', publishedLast24h: 15, scheduledNext24h: 0, remaining: 0, leftNext24h: 0 },
      tiktokVideoChecked: false,
    }
    const book = recordAnswer({}, draft(''), { ...readiness(false), publish })
    expect(liveReadiness(book, [target(draft(''))])['acc-x'].publish).toEqual(publish)
    // Typed since: the empty-text verdict no longer applies, the TikTok rule does.
    const typed = liveReadiness(book, [target(draft('hi'))])['acc-x']
    expect(typed.textCurrent).toBe(false)
    expect(typed.publish?.blockers).toEqual([{ code: 'tiktok_branded_not_private' }])
    expect(typed.publish?.dailyCap?.remaining).toBe(0)
  })

  it('matches nothing once the media or the options moved', () => {
    const book = recordAnswer({}, draft('hello'), { ...readiness(false), publish: null })
    expect(liveReadiness(book, [target(draft('hello', ['https://s/a.png']))])).toEqual({})
    expect(liveReadiness(book, [target(draft('hello', [], undefined, { 'acc-x': { privacyLevel: 'SELF_ONLY' } }))])).toEqual({})
    expect(liveReadiness(book, [{ accountId: 'acc-y', draft: { ...draft('hello'), accountId: 'acc-y' } }])).toEqual({})
  })

  it('uses the answer for the exact state even when a later one judged other text', () => {
    let book: AnswerBook = {}
    book = recordAnswer(book, draft('ab'), { ...readiness(false), publish: null })
    // A save sent before the check lands after it, for older text.
    book = recordAnswer(book, draft('a'), { ...readiness(true), publish: null })
    expect(liveReadiness(book, [target(draft('ab'))])['acc-x'].chars.overLimit).toBeUndefined()
    expect(liveReadiness(book, [target(draft('a'))])['acc-x'].chars.overLimit).toBe(true)
  })

  it('keeps a few answers per account and ignores one with nothing judged', () => {
    let book: AnswerBook = {}
    for (const text of ['1', '2', '3', '4', '5']) {
      book = recordAnswer(book, draft(text), { ...readiness(false), publish: null })
    }
    expect(book['acc-x'].map((a) => a.state)).toEqual(['5', '4', '3', '2'].map((t) => readinessState(draft(t))))
    expect(recordAnswer(book, draft('6'), null)).toBe(book)
    expect(recordAnswer(book, { ...draft('6'), accountId: undefined }, { ...readiness(false), publish: null })).toBe(book)
  })

  it('a draft save answer with no readiness records nothing', () => {
    const create: DraftSaveRequest = { kind: 'create', workspaceId: 'w', requestId: 'req-12345678', draft: draft('a') }
    const book = recordSavedReadiness({}, create, { ok: true, postId: 'new1', created: true, readiness: null, publish: null })
    expect(book).toEqual({})
  })

  it("holds TikTok's paid-partnership block through typing, and drops it when the options change", () => {
    const blocked: ServerReadiness = {
      ...readiness(false),
      publish: { blockers: [{ code: 'tiktok_branded_not_private' }], dailyCap: null, tiktokVideoChecked: false },
    }
    const options = { 'acc-x': { privacyLevel: 'SELF_ONLY', brandedContent: true } }
    const book = recordAnswer({}, draft('a', [], undefined, options), blocked)
    const view = (d: WireDraft) => publishVerdictView(liveReadiness(book, [target(d)])['acc-x']?.publish).tiktok
    expect(view(draft('a', [], undefined, options))).toEqual({ code: 'branded_not_private' })
    expect(view(draft('a longer caption', [], undefined, options))).toEqual({ code: 'branded_not_private' })
    expect(view(draft('a', [], undefined, { 'acc-x': { privacyLevel: 'PUBLIC_TO_EVERYONE', brandedContent: true } }))).toBeNull()
  })

  it('hands the page the newest state of a coalesced burst with its answer', async () => {
    const calls: Array<(res: Response) => void> = []
    const fetchImpl = jest.fn(
      () => new Promise<Response>((resolve) => { calls.push(resolve) }),
    ) as unknown as typeof fetch
    const onSaved = jest.fn()
    const saver = createDraftSaver({ getToken: async () => 't', fetchImpl, onSaved })
    const flush = () => new Promise((r) => setTimeout(r, 0))
    const body = (over: boolean) =>
      new Response(JSON.stringify({ postId: 'p1', created: false, readiness: readiness(over) }), { status: 200 })

    const a = saver.save(update(draft('a')))
    await flush()
    void saver.save(update(draft('ab')))
    const c = saver.save(update(draft('abc')))
    calls[0](body(false))
    await a
    await flush()
    calls[1](body(true))
    await c
    expect(onSaved).toHaveBeenCalledTimes(2)
    expect(onSaved.mock.calls[1][0].draft.content.text).toBe('abc')
    expect(onSaved.mock.calls[1][1].readiness.chars.overLimit).toBe(true)
    // An answer from before the send verdict existed reads as "no verdict".
    expect(onSaved.mock.calls[1][1].publish).toBeNull()
  })
})
