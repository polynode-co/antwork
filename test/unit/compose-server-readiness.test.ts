/**
 * The validation bar shows the server's readiness for a saved draft while the
 * composer still shows the post that save sent (`server-readiness.ts`), and
 * the save queue hands every landed save to the page (`onSaved`).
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
  recordSavedReadiness,
  type SavedReadiness,
} from '@/components/workspace/compose/server-readiness'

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

const draft = (text: string, mediaUrls: string[] = [], scheduledFor = '2026-11-02T10:00:00.000Z'): WireDraft => ({
  content: { text, mediaUrls },
  accountId: 'acc-x',
  scheduledFor,
})
const update = (d: WireDraft, postId = 'p1'): DraftSaveRequest => ({ kind: 'update', postId, draft: d })

describe('server readiness', () => {
  it('applies to the account while its post is the one saved', () => {
    const saved = recordSavedReadiness({}, update(draft('hello')), {
      ok: true, postId: 'p1', created: false, readiness: readiness(false), publish: null,
    })
    // The time is not part of the state: it moves without changing a verdict.
    const live = liveReadiness(saved, [
      { accountId: 'acc-x', postId: 'p1', draft: draft('hello', [], '2030-01-01T00:00:00.000Z') },
    ])
    expect(live['acc-x']).toEqual({ ...readiness(false), publish: null })
  })

  it('carries the send verdict with the draft phase, for the same state', () => {
    const publish: PublishVerdict = {
      blockers: [{ code: 'text_required' }],
      dailyCap: { limit: 15, windowHours: 24, tier: 'free', publishedLast24h: 15, scheduledNext24h: 0, remaining: 0, leftNext24h: 0 },
      tiktokVideoChecked: false,
    }
    const saved = recordSavedReadiness({}, update(draft('')), {
      ok: true, postId: 'p1', created: false, readiness: readiness(false), publish,
    })
    expect(liveReadiness(saved, [{ accountId: 'acc-x', postId: 'p1', draft: draft('') }])['acc-x'].publish).toEqual(publish)
    // Typed since: the verdict was for the empty post, so it no longer applies.
    expect(liveReadiness(saved, [{ accountId: 'acc-x', postId: 'p1', draft: draft('hi') }])).toEqual({})
  })

  it('falls back once the text or the media moved past the save', () => {
    const saved = recordSavedReadiness({}, update(draft('hello')), {
      ok: true, postId: 'p1', created: false, readiness: readiness(false), publish: null,
    })
    expect(liveReadiness(saved, [{ accountId: 'acc-x', postId: 'p1', draft: draft('hello!') }])).toEqual({})
    expect(
      liveReadiness(saved, [{ accountId: 'acc-x', postId: 'p1', draft: draft('hello', ['https://s/a.png']) }]),
    ).toEqual({})
  })

  it('drops an answer whose readiness failed, and keys by the post the server named', () => {
    let saved: Record<string, SavedReadiness> = {}
    const create: DraftSaveRequest = { kind: 'create', workspaceId: 'w', requestId: 'req-12345678', draft: draft('a') }
    saved = recordSavedReadiness(saved, create, { ok: true, postId: 'new1', created: true, readiness: readiness(true), publish: null })
    expect(saved.new1.state).toBe(readinessState(draft('a')))
    saved = recordSavedReadiness(saved, update(draft('a'), 'new1'), {
      ok: true, postId: 'new1', created: false, readiness: null, publish: null,
    })
    expect(saved).toEqual({})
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
