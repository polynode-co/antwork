/**
 * TikTok settings asked earlier (2026-11-07): a TikTok draft tells the AI to
 * ask while the user reads the draft, offering the account's last answers when
 * there are some, so the first send carries the answer instead of a
 * `tiktok_choices_needed` round trip. The choice stays the user's: an offer,
 * never a default. An unattended caller is told to stop and hand the post to
 * its owner, and every accepted answer is counted.
 */
import { assessPost, tiktokDraftNextStep, type MediaLookups } from '@/lib/posts/post-readiness'
import { resolveTikTokDispatch } from '@/lib/platforms/tiktok/dispatch-settings'
import { loadTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info-server'
import { captureServer } from '@/lib/server-analytics'
import type { TikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info'

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('this test never reads Firestore: lookups and the account are injected')
  },
}))
jest.mock('@/lib/platforms/tiktok/last-settings', () => ({
  TIKTOK_LAST_SETTINGS_FIELD: 'tiktokLastSettings',
  rememberTikTokSettings: jest.fn(async () => undefined),
}))
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({ loadTikTokCreatorInfo: jest.fn() }))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn(async () => new Map()) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>

const BASE = 'https://antwork.test'
const STORED = {
  privacyLevel: 'PUBLIC_TO_EVERYONE',
  allowComments: true,
  allowDuet: false,
  allowStitch: false,
  brandedContent: false,
  brandOrganic: false,
  aiGenerated: false,
}
const CREATOR = {
  privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
  commentDisabled: false,
  duetDisabled: false,
  stitchDisabled: false,
  maxVideoPostDurationSec: 600,
  nickname: 'Creator',
  avatarUrl: null,
} as TikTokCreatorInfo

function lookups(stored: unknown): MediaLookups & { reads: string[] } {
  const reads: string[] = []
  return {
    reads,
    mediaTypes: async () => new Map(),
    mediaDurations: async () => new Map(),
    tiktokLastSettings: async (accountId: string) => {
      reads.push(accountId)
      return stored
    },
  }
}

function draft(platform: string, l: MediaLookups, platformMetadata: Record<string, unknown> = {}) {
  return assessPost(
    { id: 'p1', platform, accountId: 'acc_tt', text: 'Hi', mediaUrls: ['https://x.test/v.mp4'], platformMetadata },
    { phase: 'draft', workspaceId: 'ws1', baseUrl: BASE, lookups: l }
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(loadTikTokCreatorInfo as jest.Mock).mockResolvedValue(CREATOR)
})

describe('a TikTok draft asks while the user reviews it', () => {
  it('offers the last settings as a question, with the exact useLast call', async () => {
    const l = lookups(STORED)
    const result = (await draft('tiktok', l)) as Loose
    expect(result.settingsRequired.lastUsed.summary).toContain('comments on')
    expect(result.settingsRequired.nextStep).toContain('in the same message')
    expect(result.settingsRequired.nextStep).toContain('"useLast": true, "userConsented": true')
    expect(result.settingsRequired.nextStep).toContain('Never assume the yes')
    expect(result.settingsRequired.blocksPublish).toBe(true)
    expect(l.reads).toEqual(['acc_tt'])
  })

  it('without last settings, says the first send returns the choices to ask', async () => {
    const result = (await draft('tiktok', lookups(null))) as Loose
    expect(result.settingsRequired.lastUsed).toBeUndefined()
    expect(result.settingsRequired.nextStep).toContain('tiktok_choices_needed')
    expect(result.settingsRequired.nextStep).toContain('Never choose for them')
  })

  it('reads nothing when the post already has its settings, or is not TikTok', async () => {
    const l = lookups(STORED)
    const chosen = (await draft('tiktok', l, { acc_tt: { privacyLevel: 'SELF_ONLY' } })) as Loose
    expect(chosen.settingsRequired).toBeNull()
    const other = (await draft('instagram', l)) as Loose
    expect(other.settingsRequired).toBeNull()
    expect(l.reads).toEqual([])
  })

  it('names the settings page when there is one', () => {
    expect(tiktokDraftNextStep(null, 'https://antwork.test/s')).toContain('https://antwork.test/s')
  })
})

describe('the send', () => {
  const post = {
    platform: 'tiktok',
    accountId: 'acc_tt',
    createdBy: 'user_1',
    content: { text: 'Hi', mediaUrls: ['https://x.test/v.mp4'] },
  }
  const send = (settings: unknown) =>
    resolveTikTokDispatch({
      postId: 'p1',
      post,
      workspaceId: 'ws1',
      settings,
      caller: 'mcp',
      account: { platform: 'tiktok', tiktokLastSettings: STORED },
    })

  it('tells an unattended caller to stop retrying and hand the post to its owner', async () => {
    const outcome = (await send(undefined)) as Loose
    expect(outcome.refusal.error).toBe('tiktok_choices_needed')
    expect(outcome.refusal.message).toContain('no person in this conversation')
    expect(outcome.refusal.message).toContain('stop retrying')
  })

  it('counts a yes to the last settings as reuse', async () => {
    const outcome = (await send({ useLast: true, userConsented: true })) as Loose
    expect(outcome.ok).toBe(true)
    expect(captureServer).toHaveBeenCalledWith(
      'user_1',
      'tiktok_settings_confirmed',
      expect.objectContaining({ via: 'reuse', caller: 'mcp', post_id: 'p1' })
    )
  })

  it('counts each choice given as answered, and nothing on a refusal', async () => {
    await send(undefined)
    expect(captureServer).not.toHaveBeenCalled()
    const outcome = (await send({
      privacyLevel: 'SELF_ONLY',
      allowComment: false,
      allowDuet: false,
      allowStitch: false,
      commercialContent: { enabled: false },
      userConsented: true,
    })) as Loose
    expect(outcome.ok).toBe(true)
    expect(captureServer).toHaveBeenCalledWith('user_1', 'tiktok_settings_confirmed', expect.objectContaining({ via: 'answered' }))
  })
})

describe('a TikTok draft carries the choices themselves (2026-11-09)', () => {
  const choices = { privacyLevel: { default: null, options: [{ value: 'SELF_ONLY', label: 'Only me' }] }, maxVideoPostDurationSec: 600 }

  function withChoices(found: unknown): MediaLookups & { asked: string[] } {
    const asked: string[] = []
    return {
      ...lookups(null),
      asked,
      tiktokChoices: async (accountId: string) => {
        asked.push(accountId)
        return found as Record<string, unknown> | null
      },
    }
  }

  const assess = (l: MediaLookups, withTikTokChoices: boolean) =>
    assessPost(
      { id: 'p1', platform: 'tiktok', accountId: 'acc_tt', text: 'Hi', mediaUrls: ['https://x.test/v.mp4'], platformMetadata: {} },
      { phase: 'draft', workspaceId: 'ws1', baseUrl: BASE, lookups: l, withTikTokChoices }
    )

  it('puts `tiktokChoices` in settingsRequired and asks from them, not from a failing send', async () => {
    const l = withChoices(choices)
    const result = (await assess(l, true)) as Loose
    expect(result.settingsRequired.tiktokChoices).toEqual(choices)
    expect(result.settingsRequired.nextStep).toContain('each choice in `tiktokChoices`')
    expect(result.settingsRequired.nextStep).not.toContain('tiktok_choices_needed')
    expect(result.settingsRequired.nextStep).toContain('Never choose for them')
    expect(l.asked).toEqual(['acc_tt'])
  })

  it('asks TikTok only when the caller wants the choices (the composer does not)', async () => {
    const l = withChoices(choices)
    const result = (await assess(l, false)) as Loose
    expect(result.settingsRequired.tiktokChoices).toBeUndefined()
    expect(l.asked).toEqual([])
  })

  it('falls back to the first send when TikTok does not answer', async () => {
    const result = (await assess(withChoices(null), true)) as Loose
    expect(result.settingsRequired.tiktokChoices).toBeUndefined()
    expect(result.settingsRequired.nextStep).toContain('tiktok_choices_needed')
  })
})
