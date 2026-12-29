/**
 * A deleted account gets no more PostHog email (#3215).
 *
 * Deletion removed every Firestore document and the Auth user, but the PostHog
 * person kept its `email` and carried no mark, so lifecycle workflows kept
 * mailing people after they left (one got an email about a draft that no longer existed) and
 * they matched every
 * broadcast audience too.
 *
 * The person is kept, because the `user_account_deleted` event on it is the
 * churn record. What changes is the event's person update: `account_disabled`
 * (excluded by the project's test-account filter, so by every trigger and
 * broadcast) and no `email`, so a workflow already past its trigger has no
 * address left for its next step.
 */

import { POST } from '@/app/api/user/delete-account/route'
import { captureServer } from '@/lib/server-analytics'

const USER = 'uid-leaving'

/** Every collection is empty; a count is 0 unless a test breaks it. */
let countFails = false
const emptyQuery = (): Record<string, unknown> => {
  const q: Record<string, unknown> = {}
  q.where = () => q
  q.get = async () => ({ empty: true, docs: [] })
  q.count = () => ({
    get: async () => {
      if (countFails) throw new Error('count unavailable')
      return { data: () => ({ count: 0 }) }
    },
  })
  return q
}
const fakeDb = {
  collection: () => ({
    ...emptyQuery(),
    doc: () => ({ set: jest.fn(async () => undefined), update: jest.fn(async () => undefined) }),
  }),
  batch: () => ({ delete: jest.fn(), commit: jest.fn(async () => undefined) }),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => fakeDb,
  getAdminAuth: () => ({
    getUser: async () => ({ metadata: { creationTime: new Date().toUTCString() } }),
    deleteUser: async () => undefined,
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { arrayRemove: jest.fn(), delete: jest.fn() },
  Timestamp: { now: () => ({}) },
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'uid-leaving' })),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/youtube-data/sweep', () => ({ eraseYouTubeDataOfUser: jest.fn(async () => undefined) }))
jest.mock('@/lib/workspace-hard-delete',() => ({ hardDeleteWorkspace: jest.fn(async () => undefined) }))
jest.mock('@/services/subscription-service', () => ({
  SubscriptionService: { getUserSubscription: jest.fn(async () => null) },
}))

const deleteAccount = () =>
  POST({ json: async () => ({ reason: 'not_given' }) } as never)

describe('POST /api/user/delete-account — PostHog person', () => {
  const stripeKey = process.env.STRIPE_SECRET_KEY
  beforeAll(() => {
    delete process.env.STRIPE_SECRET_KEY
  })
  afterAll(() => {
    if (stripeKey !== undefined) process.env.STRIPE_SECRET_KEY = stripeKey
  })
  beforeEach(() => {
    jest.clearAllMocks()
    countFails = false
  })

  const deletedEventCall = () =>
    (captureServer as jest.Mock).mock.calls.find(([, event]) => event === 'user_account_deleted')

  it('marks the person disabled and removes its email', async () => {
    const res = await deleteAccount()
    expect(res.status).toBe(200)

    const call = deletedEventCall()
    expect(call?.[0]).toBe(USER)
    const person = call?.[3]
    expect(person?.set).toEqual(expect.objectContaining({ account_disabled: true }))
    expect(person?.unset).toEqual(expect.arrayContaining(['email']))
  })

  it('still sends it when the deletion context cannot be read', async () => {
    // The context counts used to share the try with the capture, so a failed
    // count dropped the event and, now, the email suppression with it.
    countFails = true
    await deleteAccount()

    const call = deletedEventCall()
    expect(call?.[2]).toEqual(expect.objectContaining({ published_posts: null, social_accounts: null }))
    expect(call?.[3]?.set).toEqual(expect.objectContaining({ account_disabled: true }))
  })
})
