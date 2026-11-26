/**
 * #3452: the account picker ticked more accounts than the plan had room for and
 * learned the limit from a 403 on "Connect selected". A LinkedIn workspace with
 * room for 1 more account opened with the profile and its pages all ticked; the
 * person was refused twice before unticking enough.
 *
 * Now every picker platform's accounts route returns the room (`pickerRoom`),
 * the picker ticks only what fits and states the room, and a selection past it
 * is explained in the picker and never sent.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown> & { id: string }
let socialDocs: Doc[] = []
let session: Record<string, unknown> | undefined
let room: number | null = null

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'oauth_sessions') {
        return { doc: () => ({ get: async () => ({ exists: session !== undefined, data: () => session }) }) }
      }
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        get: async () => {
          const hits = socialDocs.filter((d) => Object.entries(filters).every(([k, v]) => d[k] === v))
          return { docs: hits.map((d) => ({ id: d.id, data: () => d })) }
        },
      }
      return query
    },
  }),
}))
jest.mock('@/lib/client-links/picker-auth', () => ({ pickerActorOrRespond: async () => 'owner-1' }))
const roomLookup = jest.fn(async () => room)
jest.mock('@/lib/quota-helpers', () => ({ accountRoomBeforeRefusal: () => roomLookup() }))

import { NextRequest } from 'next/server'
import { GET as linkedinAccounts } from '@/app/api/socials/linkedin/accounts/route'
import { additionsOverRoom, initialRoomSelection } from '@/lib/connections/picker-room-selection'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

/** A LinkedIn consent: the person's profile and three pages they administer. */
const LINKEDIN_ACCOUNTS = [
  { id: 'me', name: 'Ana', type: 'personal' },
  { id: '101', name: 'Shop', type: 'organization' },
  { id: '102', name: 'Studio', type: 'organization' },
  { id: '103', name: 'Lab', type: 'organization' },
]

beforeEach(() => {
  socialDocs = []
  room = null
  roomLookup.mockClear()
  session = {
    platform: 'linkedin',
    userId: 'owner-1',
    workspaceId: 'ws-1',
    accounts: LINKEDIN_ACCOUNTS,
  }
})

async function fetchAccounts() {
  const response = await linkedinAccounts(
    new NextRequest('http://localhost/api/socials/linkedin/accounts?sessionId=linkedin_1')
  )
  expect(response.status).toBe(200)
  return (await response.json()) as { slotsLeft?: number; paidAccountIds?: string[]; accounts: Array<{ id: string }> }
}

describe('a LinkedIn session with more accounts than free slots', () => {
  it('the accounts route states the room left', async () => {
    room = 1
    const data = await fetchAccounts()
    expect(data.slotsLeft).toBe(1)
    expect(data.paidAccountIds).toEqual([])
  })

  it('counts an account already paid for here as a reconnect, URN or bare id', async () => {
    room = 1
    // An older document stored the page by URN; the session has the bare id.
    socialDocs = [
      { id: 'd1', workspaceId: 'ws-1', ownerId: 'owner-1', platform: 'linkedin', accountId: 'urn:li:organization:101', billingState: 'billable', isActive: false },
      // Given back: not paid for, so picking it again takes a slot.
      { id: 'd2', workspaceId: 'ws-1', ownerId: 'owner-1', platform: 'linkedin', accountId: '102', billingState: 'released', isActive: false },
    ]
    const data = await fetchAccounts()
    expect(data.paidAccountIds).toEqual(['101'])
  })

  it('only what fits starts ticked', async () => {
    room = 1
    const data = await fetchAccounts()
    const selection = initialRoomSelection(
      data.accounts.map((a) => a.id),
      { slotsLeft: data.slotsLeft ?? null, paidIds: new Set(data.paidAccountIds) }
    )
    expect(selection.size).toBe(1)
    expect(additionsOverRoom(selection, { slotsLeft: 1, paidIds: new Set() })).toBe(0)
  })

  it('a reconnect is ticked on top of what fits, because it takes no slot', () => {
    const selection = initialRoomSelection(['me', '101', '102'], { slotsLeft: 1, paidIds: new Set(['102']) })
    expect([...selection].sort()).toEqual(['102', 'me'])
  })

  it('says nothing about room where there is no wall', async () => {
    room = null
    const data = await fetchAccounts()
    expect(data).not.toHaveProperty('slotsLeft')
    expect(initialRoomSelection(['me', '101'], { slotsLeft: null, paidIds: new Set() }).size).toBe(2)
  })

  it('fails open when the room cannot be read: the select route still enforces it', async () => {
    roomLookup.mockRejectedValueOnce(new Error('firestore down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const data = await fetchAccounts()
    expect(data).not.toHaveProperty('slotsLeft')
    expect(data.accounts).toHaveLength(4)
    warn.mockRestore()
  })
})

describe('a selection over the limit', () => {
  it('counts the additions past the room, reconnects excluded', () => {
    const room = { slotsLeft: 1, paidIds: new Set(['103']) }
    expect(additionsOverRoom(['me', '101'], room)).toBe(1)
    expect(additionsOverRoom(['me', '101', '102'], room)).toBe(2)
    expect(additionsOverRoom(['me', '103'], room)).toBe(0)
    expect(additionsOverRoom(['me', '101', '102'], { slotsLeft: null, paidIds: new Set() })).toBe(0)
  })

  const MODAL = read('src/components/connections/account-picker-modal.tsx')
  const CODE = MODAL.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

  it('is explained in the picker, with the way out', () => {
    expect(CODE).toContain("t('overLimit', { room: slotsLeft, over: overLimit })")
    expect(CODE).toContain('billingHref(')
    for (const locale of ['en', 'es']) {
      const picker = JSON.parse(read(`src/messages/${locale}.json`)).socials.picker
      expect(picker.overLimit).toEqual(expect.stringContaining('{over}'))
      expect(typeof picker.seePlans).toBe('string')
    }
  })

  it('is never sent: Connect is held and the handler returns before the request', () => {
    expect(CODE).toContain('disabled={saving || selected.size === 0 || overLimit > 0}')
    const handler = CODE.slice(CODE.indexOf('const handleConnect'))
    expect(handler.indexOf('overLimit > 0')).toBeGreaterThan(-1)
    expect(handler.indexOf('overLimit > 0')).toBeLessThan(handler.indexOf('fetch('))
  })

  it.each(['linkedin', 'facebook', 'youtube', 'google_business'])(
    'the %s accounts route returns the room',
    (platform) => {
      expect(read(`src/app/api/socials/${platform}/accounts/route.ts`)).toContain('pickerRoom(')
    }
  )
})
