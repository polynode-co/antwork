/**
 * An account's profile (MCP `update_profile`, #261): read on X, Facebook Pages
 * and YouTube; a YouTube channel's description and banner change where the
 * channel's owner is asked for `youtube.force-ssl`; every other field and
 * network refused, before any network call, with where the user changes it.
 */

const docs: Record<string, Record<string, unknown> | undefined> = {}
const canInWorkspace = jest.fn()
const isWorkspaceMember = jest.fn()
const hasFeature = jest.fn()
const forceSsl = jest.fn()
const readChannel = jest.fn()
const updateChannel = jest.fn()
const getJsonWithRefresh = jest.fn()
const getJson = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = docs[`${name}/${id}`]
          return { exists: data !== undefined, id, data: () => data }
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/workspace-access', () => ({
  canInWorkspace: (...a: unknown[]) => canInWorkspace(...a),
  isWorkspaceMember: (...a: unknown[]) => isWorkspaceMember(...a),
}))
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: (...a: unknown[]) => hasFeature(...a) }))
jest.mock('@/lib/socials/youtube-scopes', () => ({ youtubeForceSslRequestedFor: (...a: unknown[]) => forceSsl(...a) }))
jest.mock('@/lib/platforms/common/followers', () => ({
  getJson: (...a: unknown[]) => getJson(...a),
  getJsonWithRefresh: (...a: unknown[]) => getJsonWithRefresh(...a),
}))
jest.mock('@/lib/platforms/x/token', () => ({ isXTokenExpired: () => false, refreshXToken: jest.fn() }))
jest.mock('@/lib/platforms/youtube/manage', () => {
  class YouTubeScopeMissingError extends Error {}
  class YouTubeManageError extends Error {
    constructor(message: string, readonly status: number) {
      super(message)
    }
  }
  return {
    readYouTubeChannelProfile: (...a: unknown[]) => readChannel(...a),
    updateYouTubeChannelProfile: (...a: unknown[]) => updateChannel(...a),
    YouTubeScopeMissingError,
    YouTubeManageError,
    YOUTUBE_CHANNEL_DESCRIPTION_MAX: 1000,
  }
})

import {
  editableFields,
  readAccountProfile,
  unsupportedFieldsRefusal,
  updateAccountProfile,
} from '@/lib/profiles/account-profile'
import { YouTubeScopeMissingError } from '@/lib/platforms/youtube/manage'

const ACCOUNT = 'acc1234567'
const input = { workspaceId: 'ws1', accountId: ACCOUNT, actorId: 'u1' }

function account(platform: string, extra: Record<string, unknown> = {}) {
  docs[`social_accounts/${ACCOUNT}`] = {
    workspaceId: 'ws1',
    platform,
    accountId: platform === 'youtube' ? 'UCchannel' : 'p1',
    accessToken: 'tok',
    tokenHealthStatus: 'healthy',
    ...extra,
  }
}

const channel = { channelId: 'UCchannel', title: 'My channel', description: 'New bio', bannerUrl: 'https://yt/banner' }

beforeEach(() => {
  jest.clearAllMocks()
  for (const key of Object.keys(docs)) delete docs[key]
  docs['workspaces/ws1'] = { ownerId: 'owner1', settings: {} }
  canInWorkspace.mockResolvedValue(true)
  isWorkspaceMember.mockResolvedValue(true)
  hasFeature.mockResolvedValue(true)
  forceSsl.mockReturnValue(true)
  updateChannel.mockResolvedValue(channel)
})

describe('what each network lets Antwork change', () => {
  it('only a YouTube channel, and only where force-ssl is asked', () => {
    expect(editableFields('youtube', 'owner1')).toEqual(['bio', 'banner'])
    forceSsl.mockReturnValue(false)
    expect(editableFields('youtube', 'owner1')).toEqual([])
    expect(editableFields('x', 'owner1')).toEqual([])
    expect(editableFields('facebook', 'owner1')).toEqual([])
  })

  it('a refused field names the network app to change it in', () => {
    const refusal = unsupportedFieldsRefusal('x', ['bio', 'avatar'], [])
    expect(refusal).toMatchObject({ code: 'profile_field_unsupported', fields: ['bio', 'avatar'], editable: [] })
    expect(refusal?.message).toContain('x.com')
    const youtube = unsupportedFieldsRefusal('youtube', ['displayName', 'bio'], ['bio', 'banner'])
    expect(youtube).toMatchObject({ fields: ['displayName'], editable: ['bio', 'banner'] })
    expect(youtube?.message).toContain('YouTube Studio')
    expect(unsupportedFieldsRefusal('youtube', ['bio'], ['bio', 'banner'])).toBeNull()
  })
})

describe('changing a profile', () => {
  it('changes a YouTube channel description', async () => {
    account('youtube')
    const out = await updateAccountProfile({ ...input, change: { bio: '  New bio ' } })
    expect(out).toMatchObject({ ok: true, changed: ['bio'], profile: { bio: 'New bio', displayName: 'My channel' } })
    expect(updateChannel).toHaveBeenCalledWith(expect.objectContaining({ id: ACCOUNT }), { description: 'New bio' })
  })

  it.each([
    ['x', { bio: 'Hi' }],
    ['facebook', { website: 'https://example.com' }],
    ['youtube', { displayName: 'New name' }],
    ['youtube', { avatarUrl: 'https://example.com/a.png' }],
  ])('refuses %s %j before any network call', async (platform, change) => {
    account(platform)
    const out = await updateAccountProfile({ ...input, change })
    expect(out).toMatchObject({ ok: false, code: 'profile_field_unsupported', status: 409 })
    expect(updateChannel).not.toHaveBeenCalled()
  })

  it('refuses a network whose profile Antwork does not handle', async () => {
    account('instagram')
    const out = await updateAccountProfile({ ...input, change: { bio: 'Hi' } })
    expect(out).toMatchObject({ ok: false, code: 'profile_unsupported' })
    expect(!out.ok && out.message).toContain('Instagram')
  })

  it('refuses a YouTube channel whose owner is not asked for force-ssl yet', async () => {
    account('youtube')
    forceSsl.mockReturnValue(false)
    const out = await updateAccountProfile({ ...input, change: { bio: 'Hi' } })
    expect(out).toMatchObject({ ok: false, code: 'profile_field_unsupported', editable: [] })
    expect(updateChannel).not.toHaveBeenCalled()
  })

  it('holds to the approvals setting: no change where every send waits for a person', async () => {
    account('youtube')
    docs['workspaces/ws1'] = { ownerId: 'owner1', settings: { requireApproval: true } }
    expect(await updateAccountProfile({ ...input, change: { bio: 'Hi' } })).toMatchObject({ ok: false, code: 'approval_required' })
    hasFeature.mockResolvedValue(false)
    expect(await updateAccountProfile({ ...input, change: { bio: 'Hi' } })).toMatchObject({ ok: true })
  })

  it('takes the settings role, and a paused account changes nothing', async () => {
    account('youtube')
    canInWorkspace.mockResolvedValue(false)
    expect(await updateAccountProfile({ ...input, change: { bio: 'Hi' } })).toMatchObject({ ok: false, code: 'role_forbidden' })
    expect(canInWorkspace).toHaveBeenCalledWith('u1', 'ws1', 'edit_settings')
    canInWorkspace.mockResolvedValue(true)
    account('youtube', { billingState: 'paused' })
    expect(await updateAccountProfile({ ...input, change: { bio: 'Hi' } })).toMatchObject({ ok: false, code: 'account_paused' })
    expect(updateChannel).not.toHaveBeenCalled()
  })

  it('checks the value: too long, angle brackets, a banner that is not an image', async () => {
    account('youtube')
    expect(await updateAccountProfile({ ...input, change: { bio: 'a'.repeat(1001) } })).toMatchObject({ code: 'invalid_profile' })
    expect(await updateAccountProfile({ ...input, change: { bio: '<b>' } })).toMatchObject({ code: 'invalid_profile' })
    expect(await updateAccountProfile({ ...input, change: { bannerUrl: 'http://example.com/b.png' } })).toMatchObject({ code: 'invalid_profile' })
    const fetchImage = jest.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers({ 'content-type': 'text/html' }), body: Buffer.from('<html>') })
    const html = await updateAccountProfile({ ...input, change: { bannerUrl: 'https://example.com/b' }, fetchImage })
    expect(html).toMatchObject({ code: 'invalid_profile' })
    expect(updateChannel).not.toHaveBeenCalled()
  })

  it('uploads a checked banner', async () => {
    account('youtube')
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
    const fetchImage = jest.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), body: png })
    const out = await updateAccountProfile({ ...input, change: { bannerUrl: 'https://example.com/b.png' }, fetchImage })
    expect(out).toMatchObject({ ok: true, changed: ['banner'] })
    expect(updateChannel.mock.calls[0][1]).toEqual({ banner: { body: png, contentType: 'image/png' } })
  })

  it('a token without the permission answers reconnect_for_profile', async () => {
    account('youtube')
    updateChannel.mockRejectedValue(new YouTubeScopeMissingError('missing'))
    expect(await updateAccountProfile({ ...input, change: { bio: 'Hi' } })).toMatchObject({
      ok: false,
      code: 'reconnect_for_profile',
      reconnect: { platform: 'youtube', accountId: ACCOUNT },
    })
  })

  it('an account from another workspace is not found', async () => {
    account('youtube', { workspaceId: 'other' })
    expect(await updateAccountProfile({ ...input, change: { bio: 'Hi' } })).toMatchObject({ code: 'account_not_found', status: 404 })
  })
})

describe('reading a profile', () => {
  it('reads X with its website and editable fields', async () => {
    account('x')
    getJsonWithRefresh.mockResolvedValue({
      ok: true,
      data: {
        data: {
          name: 'Ana',
          username: 'ana',
          description: 'Bio',
          url: 'https://t.co/x',
          entities: { url: { urls: [{ expanded_url: 'https://ana.dev' }] } },
          profile_image_url: 'https://pbs/img_normal.jpg',
        },
      },
    })
    const out = await readAccountProfile(input)
    expect(out).toMatchObject({
      ok: true,
      platform: 'x',
      editable: [],
      profile: { displayName: 'Ana', handle: '@ana', bio: 'Bio', website: 'https://ana.dev', avatarUrl: 'https://pbs/img_400x400.jpg' },
    })
  })

  it('reads a Facebook Page', async () => {
    account('facebook')
    getJson.mockResolvedValue({ ok: true, data: { name: 'Cafe', about: 'Coffee', picture: { data: { url: 'https://fb/p' } } } })
    expect(await readAccountProfile(input)).toMatchObject({ ok: true, profile: { displayName: 'Cafe', bio: 'Coffee', avatarUrl: 'https://fb/p' } })
  })

  it('reads a YouTube channel with what can change', async () => {
    account('youtube')
    readChannel.mockResolvedValue(channel)
    expect(await readAccountProfile(input)).toMatchObject({ ok: true, editable: ['bio', 'banner'], profile: { bannerUrl: 'https://yt/banner' } })
  })

  it('a refused token is a reconnect, a network error a platform_error', async () => {
    account('x')
    getJsonWithRefresh.mockResolvedValue({ ok: false, status: 401 })
    expect(await readAccountProfile(input)).toMatchObject({ code: 'reconnect_for_profile' })
    getJsonWithRefresh.mockResolvedValue({ ok: false, status: 503 })
    expect(await readAccountProfile(input)).toMatchObject({ code: 'platform_error', status: 502 })
  })
})
