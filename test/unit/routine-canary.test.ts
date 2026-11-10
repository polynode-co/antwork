/**
 * The Autopilot canary receiver (#2619): it may open a run only for an internal
 * account's routine, with a fresh signature from that workspace's endpoint
 * aimed at /api/routines/canary.
 */

import { receiveCanary, CANARY_CLIENT } from '@/lib/routines/canary'
import { signWebhook } from '@/lib/webhooks/sign'
import { openRoutineRun } from '@/lib/routines/routines'
import { isInternalUser } from '@/lib/server-analytics'

const SECRET = 'whsec_' + Buffer.from('canary-test-secret-bytes').toString('base64')

let routineDoc: Record<string, unknown> | null
let endpoints: Array<Record<string, unknown>>

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'routines') {
        return { doc: () => ({ get: async () => ({ exists: !!routineDoc, data: () => routineDoc }) }) }
      }
      const q = { where: () => q, get: async () => ({ docs: endpoints.map((e) => ({ data: () => e })) }) }
      return q
    },
  }),
}))
jest.mock('@/lib/webhooks/secret', () => ({ openWebhookSecret: (s: unknown) => s }))
jest.mock('@/lib/server-analytics', () => ({ isInternalUser: jest.fn(async () => true) }))
jest.mock('@/lib/routines/routines', () => ({ ROUTINES_COLLECTION: 'routines', openRoutineRun: jest.fn(async () => ({ ok: true, context: {} })) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

const NOW = 1_800_000_000_000
const body = (o: Record<string, unknown> = {}) =>
  JSON.stringify({ id: 'evt_1', type: 'routine.due', workspaceId: 'ws1', data: { routine: { id: 'r1' }, dueAt: new Date(NOW - 60_000).toISOString() }, ...o })
const signed = (b: string, secret = SECRET, ts = Math.floor(NOW / 1000)) => ({
  body: b,
  headers: { id: 'evt_1', timestamp: String(ts), signature: signWebhook(secret, 'evt_1', ts, b) },
  now: NOW,
})

describe('receiveCanary', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    routineDoc = { workspaceId: 'ws1', ownerId: 'iker' }
    endpoints = [{ url: 'https://antwork.io/api/routines/canary', secretSealed: SECRET, status: 'active' }]
  })

  it('opens the run for a signed routine.due on an internal routine', async () => {
    const r = await receiveCanary(signed(body()))
    expect(r).toEqual({ status: 200, outcome: 'ran', routineId: 'r1' })
    expect(openRoutineRun).toHaveBeenCalledWith(expect.objectContaining({ routineId: 'r1', workspaceId: 'ws1', actorId: 'iker', client: CANARY_CLIENT }))
  })

  it('refuses a wrong signature', async () => {
    const r = await receiveCanary(signed(body(), 'whsec_' + Buffer.from('another-secret').toString('base64')))
    expect(r.status).toBe(401)
    expect(openRoutineRun).not.toHaveBeenCalled()
  })

  it('refuses a stale timestamp', async () => {
    const r = await receiveCanary(signed(body(), SECRET, Math.floor(NOW / 1000) - 3600))
    expect(r.status).toBe(401)
  })

  it('refuses a signature from an endpoint aimed somewhere else', async () => {
    endpoints = [{ url: 'https://example.com/hook', secretSealed: SECRET, status: 'active' }]
    expect((await receiveCanary(signed(body()))).status).toBe(401)
  })

  it('refuses a routine of an external account', async () => {
    ;(isInternalUser as jest.Mock).mockResolvedValueOnce(false)
    expect((await receiveCanary(signed(body()))).status).toBe(404)
    expect(openRoutineRun).not.toHaveBeenCalled()
  })

  it('answers a test ping without opening anything', async () => {
    const r = await receiveCanary(signed(body({ type: 'ping' })))
    expect(r).toMatchObject({ status: 200, outcome: 'ignored' })
    expect(openRoutineRun).not.toHaveBeenCalled()
  })
})
