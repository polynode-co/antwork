import { secondNetworkOffer } from '@/lib/posts/second-network-offer'
import { flagIsOn, secondNetworkEventProps } from '@/lib/posts/second-network-offer-shared'
import { isFirstPublish } from '@/lib/routines/autopilot-offer'

type Post = { id: string; platform: string }
type Account = { id: string; platform: string; accountName?: string; connectedAt?: string }

/** A fake admin Firestore: published `posts`, active `social_accounts`, N `routines`. */
function fakeDb(published: Post[], accounts: Account[], routines = 0) {
  const reads: string[] = []
  const collection = (name: string) => {
    const query = {
      where: () => query,
      limit: () => query,
      get: async () => {
        reads.push(name)
        if (name === 'posts') {
          return { docs: published.map((p) => ({ id: p.id, data: () => p })), empty: published.length === 0 }
        }
        if (name === 'social_accounts') {
          return { docs: accounts.map((a) => ({ id: a.id, data: () => a })), empty: accounts.length === 0 }
        }
        return { docs: Array.from({ length: routines }, () => ({})), empty: routines === 0 }
      },
    }
    return query
  }
  const db = { collection } as unknown as Parameters<typeof secondNetworkOffer>[0]
  return { db, reads }
}

const on = async () => 'test'
const off = async () => 'control'

const linkedin: Account = { id: 'li', platform: 'linkedin', accountName: 'Acme', connectedAt: '2026-11-01T00:00:00Z' }
const x: Account = { id: 'x1', platform: 'x', accountName: 'Acme on X', connectedAt: '2026-11-02T00:00:00Z' }
const threads: Account = { id: 'th', platform: 'threads', accountName: 'Acme on Threads', connectedAt: '2026-11-03T00:00:00Z' }

describe('secondNetworkOffer (#3626)', () => {
  it('offers a connect after the first publish on a one-network workspace', async () => {
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [linkedin])
    const { offer, variant } = await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', on)
    expect(offer).toEqual({ kind: 'connect', publishedPlatform: 'linkedin', variant: 'test' })
    expect(variant).toBe('test')
  })

  it('counts two accounts on one network as one network', async () => {
    const other: Account = { id: 'li2', platform: 'linkedin', accountName: 'Me' }
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [linkedin, other])
    expect((await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', on)).offer?.kind).toBe('connect')
  })

  it('offers a draft for a second network already connected, the earliest connected first', async () => {
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [threads, linkedin, x])
    const { offer } = await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', on)
    expect(offer).toEqual({
      kind: 'draft',
      publishedPlatform: 'linkedin',
      variant: 'test',
      accountId: 'x1',
      platform: 'x',
      accountName: 'Acme on X',
      sourcePostId: 'p1',
    })
  })

  it('offers nothing on a later publish, and reads neither accounts nor the flag', async () => {
    const { db, reads } = fakeDb([{ id: 'old', platform: 'linkedin' }, { id: 'p1', platform: 'linkedin' }], [linkedin])
    const flag = jest.fn(on)
    expect(await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', flag)).toEqual({ offer: null, variant: null })
    expect(reads).toEqual(['posts'])
    expect(flag).not.toHaveBeenCalled()
  })

  it('offers nothing when the post already went to every connected network', async () => {
    const { db } = fakeDb(
      [{ id: 'p1', platform: 'linkedin' }, { id: 'p2', platform: 'x' }],
      [linkedin, x]
    )
    const flag = jest.fn(on)
    expect((await secondNetworkOffer(db, 'ws1', ['p1', 'p2'], 'u1', flag)).offer).toBeNull()
    expect(flag).not.toHaveBeenCalled()
  })

  it('is today\'s behaviour with the flag off, and says the variant', async () => {
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [linkedin, x])
    expect(await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', off)).toEqual({ offer: null, variant: 'control' })
    expect(await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', async () => false)).toEqual({ offer: null, variant: 'false' })
  })

  it('offers nothing when the flag cannot be read', async () => {
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [linkedin])
    expect(await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', async () => null)).toEqual({ offer: null, variant: null })
  })

  it('reads a boolean rollout as on', async () => {
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [linkedin])
    expect((await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', async () => true)).offer?.variant).toBe('true')
    expect(flagIsOn(true)).toBe(true)
    expect(flagIsOn('test')).toBe(true)
    expect(flagIsOn('control')).toBe(false)
    expect(flagIsOn(null)).toBe(false)
  })

  it('keeps the Autopilot offer: the same first publish still offers it with no routine', async () => {
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [linkedin])
    expect(await isFirstPublish(db, 'ws1', ['p1'])).toBe(true)
    expect((await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', on)).offer).not.toBeNull()
  })

  it('still offers a second network when Autopilot is already on', async () => {
    const { db } = fakeDb([{ id: 'p1', platform: 'linkedin' }], [linkedin], 1)
    expect(await isFirstPublish(db, 'ws1', ['p1'])).toBe(false)
    expect((await secondNetworkOffer(db, 'ws1', ['p1'], 'u1', on)).offer?.kind).toBe('connect')
  })
})

describe('secondNetworkEventProps', () => {
  it('carries the offer, the network offered and the flag variant', () => {
    const draft = {
      kind: 'draft' as const,
      publishedPlatform: 'linkedin',
      variant: 'test',
      accountId: 'x1',
      platform: 'x',
      accountName: 'Acme on X',
      sourcePostId: 'p1',
    }
    expect(secondNetworkEventProps(draft)).toEqual({
      offer: 'draft',
      platform: 'x',
      published_platform: 'linkedin',
      variant: 'test',
      '$feature/second-network-offer': 'test',
    })
    const connect = { kind: 'connect' as const, publishedPlatform: 'linkedin', variant: 'test' }
    expect(secondNetworkEventProps(connect).platform).toBeNull()
    expect(secondNetworkEventProps(connect, 'threads').platform).toBe('threads')
  })
})
