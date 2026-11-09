/**
 * One Slack account is one Slack workspace; each post names its channel, as
 * a Pinterest pin names its board (`slack/channels.ts`). This covers where a
 * post goes (its channel, the default, a legacy account's own), the dispatch
 * guard that refuses one with neither, and the channel a caller names (an id
 * or #name) checked against the person's channels for MCP and the API.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import type { SocialAccount } from '@/types/database'
import {
  chosenSlackChannel,
  clearSlackChannelCache,
  effectiveSlackChannel,
  isLegacySlackAccount,
  legacySlackUpgrade,
  matchSlackChannel,
  slackDefaultChannel,
  slackLegacyChannelId,
} from '@/lib/platforms/slack/channels'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { resolveSlackChannelChoice, slackChannelContext } from '@/lib/posts/slack-channel-input'
import { prepareDraft } from '@/lib/posts/draft-entries'
import { prepareEdit } from '@/lib/posts/edit-input'
import { createDraftContext, type DraftAccount } from '@/lib/posts/draft-input'

const workspaceAccount = {
  id: 'acc1',
  workspaceId: 'ws1',
  platform: 'slack',
  isActive: true,
  accountId: 'T1',
  accountName: 'Acme',
  accessToken: 'xoxp-1',
  slackTeamId: 'T1',
} as unknown as SocialAccount
const legacy = {
  ...workspaceAccount,
  id: 'Ex4mpleSlackAcct0001',
  accountId: 'C0EXAMPLE01',
  accountName: '#new-channel · Polynode',
  slackChannelName: 'new-channel',
  slackTeamName: 'Polynode',
} as unknown as SocialAccount

const channels = [
  { id: 'C0EXAMPLE01', name: 'new-channel', is_private: false },
  { id: 'G55555555', name: 'Launch', is_private: true },
]
const fetchMock = jest.fn()

beforeEach(() => {
  clearSlackChannelCache()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string) => {
    expect(String(input)).toBe('https://slack.com/api/users.conversations')
    return Response.json({ ok: true, channels, response_metadata: { next_cursor: '' } })
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('where a Slack post goes', () => {
  it("is the post's own channel, else the account's default, else nowhere", () => {
    const meta = { acc1: { channelId: 'C9', channelName: 'random' } }
    expect(chosenSlackChannel(meta, 'acc1')).toEqual({ id: 'C9', name: 'random' })
    expect(effectiveSlackChannel({ ...workspaceAccount, defaultChannelId: 'C1' }, meta)).toEqual({ id: 'C9', name: 'random' })
    expect(effectiveSlackChannel({ ...workspaceAccount, defaultChannelId: 'C1', defaultChannelName: 'general' }, {})).toEqual({ id: 'C1', name: 'general' })
    expect(effectiveSlackChannel(workspaceAccount, {})).toBeNull()
  })

  it('reads a legacy per-channel account as a workspace account whose default is its channel', () => {
    expect(isLegacySlackAccount(legacy)).toBe(true)
    expect(isLegacySlackAccount(workspaceAccount)).toBe(false)
    expect(slackDefaultChannel(legacy)).toEqual({ id: 'C0EXAMPLE01', name: 'new-channel' })
    expect(slackLegacyChannelId(legacy)).toBe('C0EXAMPLE01')
    expect(slackLegacyChannelId(workspaceAccount)).toBeNull()
  })

  it('upgrades a legacy doc keeping its channel for old posts, and does nothing to a new one', () => {
    expect(legacySlackUpgrade(legacy)).toEqual({
      defaultChannelId: 'C0EXAMPLE01',
      defaultChannelName: 'new-channel',
      slackLegacyChannelId: 'C0EXAMPLE01',
      accountId: 'T1',
      accountName: 'Polynode',
    })
    expect(legacySlackUpgrade(workspaceAccount)).toBeNull()
    const upgraded = { ...legacy, ...legacySlackUpgrade(legacy) } as SocialAccount
    expect(isLegacySlackAccount(upgraded)).toBe(false)
    expect(slackDefaultChannel(upgraded)).toEqual({ id: 'C0EXAMPLE01', name: 'new-channel' })
  })

  it('matches a channel by id, then by #name or name, case-insensitively', () => {
    const list = channels.map((c) => ({ id: c.id, name: c.name, isPrivate: c.is_private }))
    expect(matchSlackChannel(list, 'G55555555')?.name).toBe('Launch')
    expect(matchSlackChannel(list, '#launch')?.id).toBe('G55555555')
    expect(matchSlackChannel(list, 'New-Channel')?.id).toBe('C0EXAMPLE01')
    expect(matchSlackChannel(list, '#nope')).toBeNull()
  })
})

describe('the dispatch guard', () => {
  const lookups = (hasDefault: boolean) => ({
    mediaTypes: async () => new Map(),
    mediaDurations: async () => new Map(),
    slackHasDefaultChannel: jest.fn(async () => hasDefault),
  })
  const slackPost = (meta: unknown = {}) => ({ platform: 'slack', accountId: 'acc1', content: { text: 'hello' }, platformMetadata: meta })

  it('refuses a Slack post with no channel on an account with no default', async () => {
    const refusal = await dispatchRefusal('p1', slackPost(), 'ws1', lookups(false))
    expect(refusal).toMatchObject({ error: 'slack_channel_required', platform: 'slack' })
    expect(String(refusal?.message)).toMatch(/Pick a Slack channel/)
    expect(String(refusal?.settingsUrl)).toContain('focus=settings')
  })

  it('lets it through with its own channel (no account read) or a default', async () => {
    const own = lookups(false)
    expect(await dispatchRefusal('p1', slackPost({ acc1: { channelId: 'C1' } }), 'ws1', own)).toBeNull()
    expect(own.slackHasDefaultChannel).not.toHaveBeenCalled()
    expect(await dispatchRefusal('p1', slackPost(), 'ws1', lookups(true))).toBeNull()
  })

  it('never asks about other platforms', async () => {
    const l = lookups(false)
    expect(await dispatchRefusal('p1', { platform: 'linkedin', accountId: 'a', content: { text: 'hi' } }, 'ws1', l)).toBeNull()
    expect(l.slackHasDefaultChannel).not.toHaveBeenCalled()
  })
})

describe('a channel named by MCP or the API', () => {
  it('resolves an id or #name to the stored channel, and refuses an unknown one with the real list', async () => {
    expect(await resolveSlackChannelChoice(workspaceAccount, '#launch')).toEqual({ channel: { id: 'G55555555', name: 'Launch' } })
    const refused = await resolveSlackChannelChoice(workspaceAccount, '#nope')
    expect(refused).toMatchObject({ error: 'unknown_slack_channel' })
    // By name, as the listing sorts them.
    expect((refused as unknown as { slackChannels: unknown }).slackChannels).toEqual([
      { id: 'G55555555', name: '#Launch' },
      { id: 'C0EXAMPLE01', name: '#new-channel' },
    ])
  })

  it('keeps the listing a minute per account', async () => {
    await resolveSlackChannelChoice(workspaceAccount, '#launch')
    await resolveSlackChannelChoice(workspaceAccount, 'G55555555')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('accepts an id as given when Slack cannot be asked, and refuses a name it cannot look up', async () => {
    fetchMock.mockImplementation(async () => Response.json({ ok: false, error: 'internal_error' }))
    expect(await resolveSlackChannelChoice(workspaceAccount, 'C12345678')).toEqual({ channel: { id: 'C12345678', name: '' } })
    expect(await resolveSlackChannelChoice(workspaceAccount, '#launch')).toMatchObject({ error: 'unknown_slack_channel' })
  })

  it('lists the channels and the default for get_post_context', async () => {
    const context = await slackChannelContext(legacy)
    expect(context.slackChannels).toHaveLength(2)
    expect(context.defaultSlackChannel).toEqual({ id: 'C0EXAMPLE01', name: '#new-channel' })
    expect(String(context.slackChannelInstruction)).toContain('#new-channel')
    const none = await slackChannelContext(workspaceAccount)
    expect(none.defaultSlackChannel).toBeNull()
    expect(String(none.slackChannelInstruction)).toMatch(/no default channel/)
  })

  it("stores a create_post's slack_channel on the draft, and refuses it on another platform", async () => {
    const ctx = createDraftContext('ws1')
    const draft = await prepareDraft(ctx, { accountId: 'acc1', text: 'hi', slackChannel: '#launch' }, 0, workspaceAccount as unknown as DraftAccount, 'mcp')
    expect('error' in draft).toBe(false)
    if ('error' in draft) return
    expect(draft.slackChannel).toEqual({ id: 'G55555555', name: 'Launch' })
    expect(draft.platformMetadata).toEqual({ acc1: { channelId: 'G55555555', channelName: 'Launch' } })

    const linkedin = { ...workspaceAccount, platform: 'linkedin' } as unknown as DraftAccount
    expect(await prepareDraft(ctx, { accountId: 'acc1', text: 'hi', slackChannel: '#launch' }, 0, linkedin, 'mcp')).toEqual({
      error: 'slack_channel only applies to a Slack account.',
    })
  })

  it('drafts a post whose platform has no settings, noting the options it ignored', async () => {
    const ctx = createDraftContext('ws1')
    const linkedin = { ...workspaceAccount, platform: 'linkedin' } as unknown as DraftAccount
    const draft = await prepareDraft(ctx, { accountId: 'acc1', text: 'hi', platformOptions: { publishType: 'story' } }, 0, linkedin, 'mcp')
    expect('error' in draft ? draft : draft.note).toBe('platform_options was ignored: linkedin posts take only firstComment.')
  })

  it("takes the API's options.channel, and refuses an unknown one with its code", async () => {
    const ctx = createDraftContext('ws1')
    const draft = await prepareDraft(ctx, { accountId: 'acc1', text: 'hi', platformOptions: { channel: 'C0EXAMPLE01' } }, 0, workspaceAccount as unknown as DraftAccount, 'api')
    expect('error' in draft ? null : draft.platformMetadata).toEqual({ acc1: { channelId: 'C0EXAMPLE01', channelName: 'new-channel' } })
    const refused = await prepareDraft(ctx, { accountId: 'acc1', text: 'hi', platformOptions: { channel: '#nope' } }, 0, workspaceAccount as unknown as DraftAccount, 'api')
    expect(refused).toMatchObject({ error: 'unknown_slack_channel' })
  })

  it("moves an update_post's channel onto the post", async () => {
    const ctx = createDraftContext('ws1')
    const edit = await prepareEdit(ctx, { accountId: 'acc1', platform: 'slack', content: { text: 'hi' } }, { slackChannel: 'G55555555' }, 'mcp', async () => workspaceAccount as unknown as DraftAccount)
    expect(edit).toMatchObject({ ok: true, slackChannel: { id: 'G55555555', name: 'Launch' } })
    if (!edit.ok) return
    expect(edit.platformMetadata).toEqual({ merge: { acc1: { channelId: 'G55555555', channelName: 'Launch' } } })
  })
})
