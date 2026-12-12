/**
 * `POST /api/user/onboarding` with `flow: 'v2'` (web onboarding v2): progress
 * is kept on the user document without ending the flow, each answer is one
 * `onboarding_answer_saved` with its step and value, and the end (finished or
 * skipped) is stamped once like the questionnaire's.
 */

import { POST } from '@/app/api/user/onboarding/route'
import { captureServer } from '@/lib/server-analytics'

let stored: Record<string, unknown> = {}
const set = jest.fn(async (data: Record<string, unknown>) => {
  stored = { ...stored, ...data }
})
const get = jest.fn(async () => ({ data: () => stored }))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: () => ({ doc: () => ({ set, get }) }) })),
}))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => 'NOW' } }))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'uid-1' })),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const capture = captureServer as jest.Mock
const post = (body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body, headers: new Headers() } as any)

const progress = (step: string, answers: Record<string, unknown> = {}) => ({ step, answers, skipped: [], at: 1 })

describe('POST /api/user/onboarding — web onboarding v2', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    stored = {}
  })

  it('keeps the page and answers so far, without ending the flow', async () => {
    const res = await post({ flow: 'v2', outcome: 'progress', progress: progress('networks', { kinds: ['business'] }) })
    expect(res.status).toBe(200)
    expect(stored.onboardingFlow).toEqual(progress('networks', { kinds: ['business'] }))
    expect(stored.onboardingCompletedAt).toBeUndefined()
  })

  it('sends business and personal as one list value and person property', async () => {
    await post({
      flow: 'v2',
      outcome: 'progress',
      progress: progress('networks', { kinds: ['business', 'personal'] }),
      saved: 'about',
    })
    expect(capture).toHaveBeenCalledWith(
      'uid-1',
      'onboarding_answer_saved',
      { flow: 'v2', step: 'about', value: ['business', 'personal'], has_website: false },
      { set: { account_kinds: ['business', 'personal'] } },
    )
  })

  it('sends an answer just given as onboarding_answer_saved, with the step and value', async () => {
    await post({ flow: 'v2', outcome: 'progress', progress: progress('ai', { networks: ['linkedin', 'x'] }), saved: 'networks' })
    expect(capture).toHaveBeenCalledWith(
      'uid-1',
      'onboarding_answer_saved',
      { flow: 'v2', step: 'networks', value: ['linkedin', 'x'] },
      { set: { active_socials: ['linkedin', 'x'] } },
    )
  })

  it('sets the source once on the person', async () => {
    await post({ flow: 'v2', outcome: 'progress', progress: progress('about', { foundVia: 'google' }), saved: 'found_via' })
    expect(capture.mock.calls[0][3]).toEqual({ setOnce: { found_via: 'google' } })
  })

  it('sends nothing for a page passed without an answer', async () => {
    await post({ flow: 'v2', outcome: 'progress', progress: progress('ai'), saved: 'networks' })
    expect(capture).not.toHaveBeenCalled()
  })

  it('refuses progress on a page that does not exist', async () => {
    const res = await post({ flow: 'v2', outcome: 'progress', progress: progress('elsewhere') })
    expect(res.status).toBe(400)
    expect(stored.onboardingFlow).toBeUndefined()
  })

  it.each(['completed', 'skipped'])('stamps the end once when %s', async (outcome) => {
    const res = await post({ flow: 'v2', outcome, progress: progress('connect_ai', { ai: 'chatgpt' }) })
    expect(res.status).toBe(200)
    expect(stored.onboardingCompletedAt).toBe('NOW')
    expect(capture).toHaveBeenCalledWith('uid-1', 'onboarding_finished', {
      outcome,
      flow: 'v2',
      ended_on: 'connect_ai',
      ai_tools: ['chatgpt'],
    })

    capture.mockClear()
    const again = await post({ flow: 'v2', outcome, progress: progress('done') })
    expect(await again.json()).toMatchObject({ alreadyRecorded: true })
    expect(capture).not.toHaveBeenCalled()
  })
})
