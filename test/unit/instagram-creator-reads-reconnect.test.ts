/**
 * #2765: Instagram owners whose connection cannot read other creators
 * (Business Discovery runs only on the Facebook-based login) are told once,
 * in the app and in get_post_context, before the refusal. The rule that picks
 * the account, and the accounts route that hands it to the in-app notice only
 * for a paid owner.
 */
import { instagramCreatorReadsReconnectTarget } from '@/lib/platforms/discovery/instagram-reconnect'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

let rows: Array<{ id: string; data: Record<string, unknown> }> = []
const hasDiscovery = jest.fn(async (_owner?: string) => true)

jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn(async () => ({ userId: 'u1' })) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasDiscovery: (o?: string) => hasDiscovery(o) }))
jest.mock('@/lib/firebase-admin', () => {
  const query = (filters: string[]) => ({
    where: (field: string, _op: string, value: unknown) => query([...filters, `${field}=${String(value)}`]),
    get: async () => ({
      docs: filters.includes('isActive=true') ? rows.map((r) => ({ id: r.id, data: () => r.data })) : [],
    }),
  })
  return {
    getAdminDb: () => ({
      collection: (name: string) =>
        name === 'workspaces'
          ? { doc: () => ({ get: async () => ({ get: (f: string) => (f === 'ownerId' ? 'owner-1' : undefined) }) }) }
          : query([]),
    }),
  }
})

import { GET } from '@/app/api/workspace/[workspaceId]/social-accounts/route'

const call = async () =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (await GET({} as any, { params: Promise.resolve({ workspaceId: 'ws-1' }) })).json()

const ig = (id: string, loginType?: string) => ({ id, platform: 'instagram', ...(loginType ? { loginType } : {}) })

describe('instagramCreatorReadsReconnectTarget', () => {
  it('names the first Instagram account when every one is on the Instagram login', () => {
    expect(
      instagramCreatorReadsReconnectTarget([
        { id: 'li', platform: 'linkedin' },
        ig('a', 'instagram_business_login'),
        ig('b', 'instagram_business_login'),
      ]),
    ).toBe('a')
  })

  it('is null when any Instagram account can already read creators', () => {
    expect(instagramCreatorReadsReconnectTarget([ig('a', 'instagram_business_login'), ig('b', 'unified_login')])).toBeNull()
    expect(instagramCreatorReadsReconnectTarget([ig('a', 'facebook_login')])).toBeNull()
    expect(instagramCreatorReadsReconnectTarget([ig('a')])).toBeNull()
  })

  it('is null without Instagram', () => {
    expect(instagramCreatorReadsReconnectTarget([{ id: 'x', platform: 'x' }])).toBeNull()
  })
})

describe('what the reconnect needs', () => {
  it('names the Business portfolio, and no Facebook Page, in the notice and the API docs of every locale', () => {
    for (const messages of [en, es]) {
      for (const text of [
        messages.socials.creatorReadsNotice.body,
        JSON.stringify(messages).match(/"instagram_reconnect_for_discovery":"((?:[^"\\]|\\.)*)"/)?.[1],
      ]) {
        expect(text).toMatch(/Meta Business portfolio|portfolio empresarial de Meta/)
        expect(text).not.toMatch(/Facebook Page|[Pp]ágina de Facebook/)
      }
    }
  })
})

describe('GET social-accounts: creatorReadsReconnectAccountId', () => {
  beforeEach(() => {
    hasDiscovery.mockReset().mockResolvedValue(true)
  })

  it('names the account for a paid owner whose Instagram is on the Instagram login', async () => {
    rows = [{ id: 'acc-ig', data: { platform: 'instagram', loginType: 'instagram_business_login', accessToken: 'S' } }]
    const body = await call()
    expect(body.creatorReadsReconnectAccountId).toBe('acc-ig')
    expect(hasDiscovery).toHaveBeenCalledWith('owner-1')
  })

  it('leaves it out on Free, where the plan refuses creator reads first', async () => {
    hasDiscovery.mockResolvedValue(false)
    rows = [{ id: 'acc-ig', data: { platform: 'instagram', loginType: 'instagram_business_login' } }]
    expect((await call()).creatorReadsReconnectAccountId).toBeUndefined()
  })

  it('leaves it out when the workspace already has a reader, without asking the plan', async () => {
    rows = [{ id: 'acc-ig', data: { platform: 'instagram', loginType: 'unified_login' } }]
    expect((await call()).creatorReadsReconnectAccountId).toBeUndefined()
    expect(hasDiscovery).not.toHaveBeenCalled()
  })
})
