/**
 * The browser's read of a workspace's connected accounts, for owners and
 * members alike. The documents hold every platform's OAuth tokens, and
 * Firestore rules cannot hide fields, so the browser reads through this route,
 * which leaves them out.
 */
import { publicSocialAccount } from '@/lib/socials/public-account'

let rows: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {}

jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'member-1' })),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
const member = jest.fn(async (...args: [string | undefined, string | undefined]) => args.length > 0)
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: (uid?: string, wid?: string) => member(uid, wid),
}))
jest.mock('@/lib/firebase-admin', () => {
  // Immutable, as Firestore's are: the route derives two queries from one base.
  const query = (filters: string[]) => ({
    where: (field: string, _op: string, value: unknown) => query([...filters, `${field}=${String(value)}`]),
    get: async () => {
      const key = filters.find((f) => f.startsWith('isActive') || f.startsWith('billingState')) ?? ''
      return { docs: (rows[key] ?? []).map((r) => ({ id: r.id, data: () => r.data })) }
    },
  })
  return { getAdminDb: () => ({ collection: () => query([]) }) }
})

import { GET } from '@/app/api/workspace/[workspaceId]/social-accounts/route'

const call = async () =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  GET({} as any, { params: Promise.resolve({ workspaceId: 'ws-1' }) })

const ts = (iso: string) => ({ toDate: () => new Date(iso) })

beforeEach(() => {
  member.mockResolvedValue(true)
  rows = {
    'isActive=true': [
      {
        id: 'acc-ig',
        data: {
          platform: 'instagram',
          workspaceId: 'ws-1',
          ownerId: 'owner-1',
          accessToken: 'IG-SECRET',
          mainAccessToken: 'FB-SECRET',
          refreshToken: 'R-SECRET',
          tokenHealthStatus: 'healthy',
          connectedAt: ts('2026-10-01T00:00:00Z'),
        },
      },
    ],
    'billingState=pending_payment': [
      { id: 'acc-bsky', data: { platform: 'bluesky', accessJwt: 'JWT-1', refreshJwt: 'JWT-2' } },
    ],
  }
})

describe('publicSocialAccount', () => {
  it('drops every credential and keeps what the UI shows', () => {
    const out = publicSocialAccount('a', {
      accessToken: 't', refreshToken: 'r', mainAccessToken: 'm', pageAccessToken: 'p',
      accessJwt: 'j', refreshJwt: 'k', clientSecret: 's', appPassword: 'pw',
      tokenHealthStatus: 'expired', refreshTokenExpiresAt: ts('2027-01-01T00:00:00Z'),
      accountName: 'Me', postDefaults: { privacy: 'public' },
    })
    expect(out).toEqual({
      id: 'a',
      tokenHealthStatus: 'expired',
      refreshTokenExpiresAt: '2027-01-01T00:00:00.000Z',
      accountName: 'Me',
      postDefaults: { privacy: 'public' },
      hasRefreshToken: true,
    })
  })
})

describe('GET /api/workspace/[id]/social-accounts', () => {
  it("answers a member with the workspace's accounts and none of the tokens", async () => {
    const res = await call()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(member).toHaveBeenCalledWith('member-1', 'ws-1')
    expect(body.accounts).toEqual([
      expect.objectContaining({ id: 'acc-ig', platform: 'instagram', connectedAt: '2026-10-01T00:00:00.000Z', hasRefreshToken: true }),
    ])
    expect(body.pending).toEqual([expect.objectContaining({ id: 'acc-bsky', hasRefreshToken: false })])
    expect(JSON.stringify(body)).not.toMatch(/SECRET|JWT-/)
  })

  it('answers anyone outside the workspace as if it did not exist', async () => {
    member.mockResolvedValue(false)
    const res = await call()
    expect(res.status).toBe(404)
  })
})
