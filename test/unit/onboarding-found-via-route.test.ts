/**
 * The source question on its own, from the MCP consent screen.
 *
 * People who sign up inside Claude or ChatGPT can connect and post without ever
 * opening Connections, where the questionnaire lives, so their source went
 * unrecorded. Pinned here: the answer lands on the person once, is stamped
 * separately from the questionnaire so the other two questions still show,
 * and a later questionnaire is accepted without the question it already has.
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

describe('POST /api/user/onboarding — found_via', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    stored = {}
  })

  it('records the source once on the person and stamps it apart from the questionnaire', async () => {
    const res = await post({ outcome: 'found_via', answers: { foundVia: 'ai_assistant' } })
    expect(res.status).toBe(200)
    expect(stored.foundViaAnsweredAt).toBe('NOW')
    expect(stored.onboardingCompletedAt).toBeUndefined()
    expect(capture).toHaveBeenCalledWith(
      'uid-1',
      'found_via_answered',
      { found_via: 'ai_assistant', answered_on: 'mcp_consent' },
      { setOnce: { found_via: 'ai_assistant' } },
    )
  })

  it('keeps "other" text only with "other"', async () => {
    await post({ outcome: 'found_via', answers: { foundVia: 'other', foundViaOther: ' a podcast ' } })
    expect(capture.mock.calls[0][3]).toEqual({ setOnce: { found_via: 'other', found_via_other: 'a podcast' } })
  })

  it('refuses a missing or unknown source', async () => {
    expect((await post({ outcome: 'found_via', answers: {} })).status).toBe(400)
    expect((await post({ outcome: 'found_via', answers: { foundVia: 'tv' } })).status).toBe(400)
    expect(capture).not.toHaveBeenCalled()
  })

  it('does not record twice', async () => {
    stored = { foundViaAnsweredAt: 'EARLIER' }
    const res = await post({ outcome: 'found_via', answers: { foundVia: 'google' } })
    expect(await res.json()).toMatchObject({ alreadyRecorded: true })
    expect(capture).not.toHaveBeenCalled()
  })

  it('accepts a later completed questionnaire without the source question', async () => {
    stored = { foundViaAnsweredAt: 'EARLIER' }
    const res = await post({
      outcome: 'completed',
      answers: { foundVia: null, aiTools: ['claude'], activeSocials: ['instagram'] },
    })
    expect(res.status).toBe(200)
    expect(stored.onboardingCompletedAt).toBe('NOW')
    expect(capture.mock.calls[0][2]).toEqual({
      outcome: 'completed',
      ai_tools: ['claude'],
      active_socials: ['instagram'],
    })
  })

  it('still requires the source from someone who never answered it', async () => {
    const res = await post({
      outcome: 'completed',
      answers: { aiTools: ['claude'], activeSocials: ['instagram'] },
    })
    expect(res.status).toBe(400)
  })
})
