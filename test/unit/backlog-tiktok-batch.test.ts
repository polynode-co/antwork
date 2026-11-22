/**
 * One TikTok answer for a batch in the Drafts tab's "Schedule into free slots"
 * (#3053), as a chat and the API already take one (#3052).
 *
 * The rules that must hold whatever the UI does:
 * - nothing is chosen for the person: no entry, or no consent, sends nothing;
 * - an answer is per TikTok account and never covers another account;
 * - a draft with settings chosen in the composer keeps them;
 * - each draft is still sent on its own, so one refusal does not stop the rest.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const sendStoredPost = jest.fn()
const loadOwnPost = jest.fn()

jest.mock('@/lib/workspace-access', () => ({ canInWorkspace: jest.fn(async () => true) }))
jest.mock('@/lib/api-v1/send', () => ({
  loadOwnPost: (...a: unknown[]) => loadOwnPost(...(a as [])),
  sendStoredPost: (...a: unknown[]) => sendStoredPost(...(a as [])),
}))
jest.mock('@/lib/posts/next-slot', () => ({
  resolveNextSlot: jest.fn(async () => ({ ok: true, at: new Date('2026-12-01T09:00:00Z') })),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => {}) }))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({ loadTikTokCreatorInfo: jest.fn() }))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn() }))
jest.mock('@/lib/platforms/tiktok/last-settings', () => ({
  TIKTOK_LAST_SETTINGS_FIELD: 'tiktokLastSettings',
  rememberTikTokSettings: jest.fn(),
}))

import { backlogTikTokSettingsFor, parseBacklogTikTokSettings, scheduleBacklog } from '@/lib/ideas/backlog'
import { tiktokAccountsNeedingSettings, tiktokAnswerComplete, tiktokBatchAnswer } from '@/lib/posts/bulk-tiktok'

type Doc = Record<string, unknown>
const posts: Record<string, Doc> = {}
const draft = (id: string, fields: Doc) => {
  posts[id] = { status: 'draft', workspaceId: 'ws-1', ...fields }
}

beforeEach(() => {
  jest.clearAllMocks()
  for (const key of Object.keys(posts)) delete posts[key]
  loadOwnPost.mockImplementation(async (postId: string) => (posts[postId] ? { id: postId, data: () => posts[postId] } : null))
  sendStoredPost.mockResolvedValue({ ok: true, retried: false })
})

const ANSWER = { privacyLevel: 'PUBLIC_TO_EVERYONE', allowComments: true, brandOrganic: true, userConsented: true }

describe('parseBacklogTikTokSettings', () => {
  it('turns the panel’s answer into the shape a send checks, with the consent', () => {
    const parsed = parseBacklogTikTokSettings({ 'tt-1': ANSWER })
    expect(parsed.ok && parsed.byAccount.get('tt-1')).toEqual({
      privacyLevel: 'PUBLIC_TO_EVERYONE',
      allowComment: true,
      allowDuet: false,
      allowStitch: false,
      commercialContent: { enabled: true, yourBrand: true, brandedContent: false },
      aiGenerated: false,
      userConsented: true,
    })
  })

  it('uses nothing the person did not agree to', () => {
    const parsed = parseBacklogTikTokSettings({ 'tt-1': { privacyLevel: 'PUBLIC_TO_EVERYONE' }, 'tt-2': { ...ANSWER, userConsented: 'yes' } })
    expect(parsed.ok && parsed.byAccount.size).toBe(0)
  })

  it('takes no settings as none, and refuses a shape it cannot read', () => {
    expect(parseBacklogTikTokSettings(undefined)).toEqual({ ok: true, byAccount: new Map() })
    expect(parseBacklogTikTokSettings(['x']).ok).toBe(false)
    expect(parseBacklogTikTokSettings({ 'tt-1': 'PUBLIC_TO_EVERYONE' }).ok).toBe(false)
  })
})

describe('backlogTikTokSettingsFor', () => {
  const byAccount = new Map([['tt-1', { privacyLevel: 'SELF_ONLY', userConsented: true }]])

  it('gives a TikTok draft its own account’s answer, and no other account’s', () => {
    expect(backlogTikTokSettingsFor({ platform: 'tiktok', accountId: 'tt-1' }, byAccount)).toEqual({ privacyLevel: 'SELF_ONLY', userConsented: true })
    expect(backlogTikTokSettingsFor({ platform: 'tiktok', accountId: 'tt-2' }, byAccount)).toBeUndefined()
  })

  it('leaves a draft whose settings were chosen in the composer alone', () => {
    const own = { platform: 'tiktok', accountId: 'tt-1', platformMetadata: { 'tt-1': { privacyLevel: 'FOLLOWER_OF_CREATOR' } } }
    expect(backlogTikTokSettingsFor(own, byAccount)).toBeUndefined()
  })

  it('never sends TikTok settings with another network’s draft', () => {
    expect(backlogTikTokSettingsFor({ platform: 'linkedin', accountId: 'tt-1' }, byAccount)).toBeUndefined()
  })
})

describe('scheduleBacklog with a TikTok answer', () => {
  it('sends each TikTok draft with its account’s answer and the rest as before', async () => {
    draft('a', { platform: 'tiktok', accountId: 'tt-1' })
    draft('b', { platform: 'tiktok', accountId: 'tt-1' })
    draft('c', { platform: 'tiktok', accountId: 'tt-2' })
    draft('d', { platform: 'linkedin', accountId: 'li-1' })
    draft('e', { platform: 'tiktok', accountId: 'tt-1', platformMetadata: { 'tt-1': { privacyLevel: 'SELF_ONLY' } } })

    const result = await scheduleBacklog('user-1', 'ws-1', ['a', 'b', 'c', 'd', 'e'], { 'tt-1': ANSWER })
    expect(result.ok && result.results.every((r) => r.ok)).toBe(true)

    const sentWith = Object.fromEntries(sendStoredPost.mock.calls.map(([snap, mode]) => [snap.id, mode.tiktokSettings]))
    expect(sentWith.a).toMatchObject({ privacyLevel: 'PUBLIC_TO_EVERYONE', userConsented: true })
    expect(sentWith.b).toEqual(sentWith.a)
    // Another account: no answer was given for it.
    expect(sentWith.c).toBeUndefined()
    expect(sentWith.d).toBeUndefined()
    // Its own settings, chosen in the composer, stay.
    expect(sentWith.e).toBeUndefined()
    for (const [, mode] of sendStoredPost.mock.calls) expect(mode).toMatchObject({ kind: 'schedule', actorId: 'user-1' })
  })

  it('refuses one draft alone and schedules the others', async () => {
    draft('a', { platform: 'tiktok', accountId: 'tt-1' })
    draft('b', { platform: 'tiktok', accountId: 'tt-1' })
    sendStoredPost
      .mockResolvedValueOnce({ ok: false, refusal: { code: 'tiktok_choices_needed', message: 'This video is longer than this creator may post.' } })
      .mockResolvedValueOnce({ ok: true, retried: false })

    const result = await scheduleBacklog('user-1', 'ws-1', ['a', 'b'], { 'tt-1': ANSWER })
    expect(result.ok && result.results).toEqual([
      { postId: 'a', ok: false, code: 'tiktok_choices_needed', message: 'This video is longer than this creator may post.' },
      { postId: 'b', ok: true, at: '2026-12-01T09:00:00.000Z' },
    ])
  })

  it('schedules as before when no answer is sent', async () => {
    draft('a', { platform: 'tiktok', accountId: 'tt-1' })
    await scheduleBacklog('user-1', 'ws-1', ['a'])
    expect(sendStoredPost.mock.calls[0][1]).not.toHaveProperty('tiktokSettings')
  })

  it('refuses the request, sending nothing, when the answer is not readable', async () => {
    draft('a', { platform: 'tiktok', accountId: 'tt-1' })
    const result = await scheduleBacklog('user-1', 'ws-1', ['a'], 'PUBLIC_TO_EVERYONE')
    expect(result).toMatchObject({ ok: false, code: 'invalid_body', status: 400 })
    expect(sendStoredPost).not.toHaveBeenCalled()
  })
})

describe('what the bar asks and sends', () => {
  it('asks once per TikTok account that has drafts without settings', () => {
    expect(
      tiktokAccountsNeedingSettings([
        { platform: 'tiktok', accountId: 'tt-1' },
        { platform: 'TikTok', accountId: 'tt-1', platformMetadata: {} },
        { platform: 'tiktok', accountId: 'tt-2', platformMetadata: { 'tt-2': { privacyLevel: 'SELF_ONLY' } } },
        { platform: 'tiktok', accountId: 'tt-3' },
        { platform: 'linkedin', accountId: 'li-1' },
        { platform: 'tiktok', accountId: null },
      ])
    ).toEqual([
      { accountId: 'tt-1', drafts: 2 },
      { accountId: 'tt-3', drafts: 1 },
    ])
  })

  it('asks nothing when every TikTok draft has its own settings', () => {
    expect(tiktokAccountsNeedingSettings([{ platform: 'tiktok', accountId: 'tt-1', platformMetadata: { 'tt-1': { privacyLevel: 'SELF_ONLY' } } }])).toEqual([])
  })

  it('has no complete answer until the person chooses who can see it', () => {
    expect(tiktokAnswerComplete(undefined)).toBe(false)
    expect(tiktokAnswerComplete({ allowComments: true })).toBe(false)
    expect(tiktokAnswerComplete({ privacyLevel: 'PUBLIC_TO_EVERYONE' })).toBe(true)
    // TikTok's Branded Content Policy: branded content cannot be private.
    expect(tiktokAnswerComplete({ privacyLevel: 'SELF_ONLY', brandedContent: true })).toBe(false)
  })

  it('sends only complete answers, each for its own account, marked as consented', () => {
    expect(tiktokBatchAnswer(['tt-1', 'tt-2', 'tt-3'], { 'tt-1': { privacyLevel: 'SELF_ONLY' }, 'tt-2': { allowDuet: true } })).toEqual({
      'tt-1': { privacyLevel: 'SELF_ONLY', userConsented: true },
    })
  })
})

describe('one TikTok panel, in both places', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  const fields = read('src/components/workspace/compose/tiktok-options-fields.tsx')

  it('is what the composer and the batch dialog both render', () => {
    expect(read('src/components/workspace/compose/compose-actions.tsx')).toContain('<TiktokOptionsFields')
    expect(read('src/components/posts/tables/bulk-bar.tsx')).toContain('<TiktokOptionsFields')
  })

  it('keeps what TikTok’s guidelines ask of it', () => {
    // No default privacy: the select shows what the config holds, or nothing.
    expect(fields).toContain("value={privacyLevel || ''}")
    expect(fields).not.toMatch(/privacyLevel\s*\?\?\s*['"]/)
    // Interactions are on only when the person turned them on.
    expect(fields).toContain('checked={config[item.key] === true && !item.disabledByCreator}')
    // The creator's nickname, the disclosure and the consent copy are on screen.
    expect(fields).toContain("t('tiktokPostingAs', { nickname: creatorInfo.nickname })")
    expect(fields).toContain("t('tiktokDisclosure')")
    expect(fields).toContain("config.brandedContent === true ? t('tiktokConsentBranded') : t('tiktokConsent')")
  })

  it('opens before the batch is sent, and sends only on the person’s press', () => {
    const bar = read('src/components/posts/tables/bulk-bar.tsx')
    expect(bar).toContain('if (tiktokNeeded.length > 0) setTiktokAsk(true)')
    expect(bar).toContain('onClick={() => void schedule(tiktokBatchAnswer(tiktokAccountIds, tiktokConfigs))}')
    expect(bar).toContain('disabled={busy !== null || !tiktokReady}')
    // Creator info is read only once the panel is open.
    expect(bar).toContain('accountIds: tiktokAsk ? tiktokAccountIds : []')
  })
})
