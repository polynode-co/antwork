/**
 * One-tap reuse of a TikTok account's last answers (Iker, 2026-10-30): offered
 * as `lastUsed`, applied only with `{useLast: true, userConsented: true}`,
 * re-checked against the creator's live options, and remembered after a send.
 */
import { resolveTikTokDispatch } from '@/lib/platforms/tiktok/dispatch-settings'
import { rememberTikTokSettings } from '@/lib/platforms/tiktok/last-settings'
import { loadTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info-server'
import {
  parseTikTokSettings,
  tiktokConfigToInput,
  tiktokLastUsed,
  tiktokLastUsedSummary,
} from '@/lib/platforms/tiktok/post-settings'
import { TikTokCreatorInfoError, fetchTikTokCreatorInfo, type TikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info'

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))
jest.mock('@/lib/platforms/tiktok/last-settings', () => ({
  TIKTOK_LAST_SETTINGS_FIELD: 'tiktokLastSettings',
  rememberTikTokSettings: jest.fn(async () => undefined),
}))
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({ loadTikTokCreatorInfo: jest.fn() }))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn(async () => new Map()) }))

// The refusal is plain JSON read back field by field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>

const CREATOR: TikTokCreatorInfo = {
  privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
  commentDisabled: false,
  duetDisabled: true,
  stitchDisabled: false,
  maxVideoPostDurationSec: 600,
  nickname: 'Iker on TikTok',
  avatarUrl: null,
} as TikTokCreatorInfo

const STORED = {
  privacyLevel: 'PUBLIC_TO_EVERYONE',
  allowComments: true,
  allowDuet: true,
  allowStitch: false,
  brandedContent: false,
  brandOrganic: true,
  aiGenerated: false,
}

const post = { platform: 'tiktok', accountId: 'acc_tt', content: { text: 'Hi', mediaUrls: ['https://x.test/v.mp4'] } }

function dispatch(settings: unknown, stored: unknown = STORED) {
  return resolveTikTokDispatch({
    postId: 'p1',
    post,
    workspaceId: 'ws1',
    settings,
    caller: 'mcp',
    account: { platform: 'tiktok', ...(stored ? { tiktokLastSettings: stored } : {}) },
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(loadTikTokCreatorInfo as jest.Mock).mockResolvedValue(CREATOR)
})

describe('tiktokLastUsed', () => {
  it('is null with nothing stored', () => {
    expect(tiktokLastUsed(undefined, CREATOR)).toBeNull()
    expect(tiktokLastUsed({ allowComments: true }, CREATOR)).toBeNull()
  })

  it('turns off an interaction the creator disabled since', () => {
    expect(tiktokLastUsed(STORED, CREATOR)).toMatchObject({ allowComments: true, allowDuet: false, brandOrganic: true })
  })

  it('is null when the stored audience is no longer offered', () => {
    expect(tiktokLastUsed({ ...STORED, privacyLevel: 'MUTUAL_FOLLOW_FRIENDS' }, CREATOR)).toBeNull()
  })

  it('is null for paid partnership posted as "Only me"', () => {
    expect(tiktokLastUsed({ ...STORED, privacyLevel: 'SELF_ONLY', brandedContent: true }, CREATOR)).toBeNull()
  })

  it('round-trips through the chat shape the parser takes', () => {
    const last = tiktokLastUsed(STORED, CREATOR)!
    const parsed = parseTikTokSettings({ ...tiktokConfigToInput(last), userConsented: true }, CREATOR)
    expect(parsed).toEqual({ ok: true, config: last })
    expect(tiktokLastUsedSummary(last)).toContain('comments on')
  })
})

describe('resolveTikTokDispatch with last settings', () => {
  it('offers lastUsed and asks one question when nothing is sent', async () => {
    const outcome = (await dispatch(undefined)) as Loose
    expect(outcome.ok).toBe(false)
    expect(outcome.refusal.error).toBe('tiktok_choices_needed')
    expect(outcome.refusal.message).toContain('ONE question')
    expect(outcome.refusal.message).toContain('"useLast": true')
    expect(outcome.refusal.tiktokChoices.lastUsed.settings).toMatchObject({ privacyLevel: 'PUBLIC_TO_EVERYONE', allowDuet: false })
    expect(rememberTikTokSettings).not.toHaveBeenCalled()
  })

  it('asks each choice when nothing usable is stored', async () => {
    const outcome = (await dispatch(undefined, null)) as Loose
    expect(outcome.refusal.tiktokChoices.lastUsed).toBeUndefined()
    expect(outcome.refusal.message).toContain('each one')
  })

  it('never applies stored answers without consent', async () => {
    const outcome = (await dispatch({ useLast: true })) as Loose
    expect(outcome.ok).toBe(false)
    expect(outcome.refusal.problems[0]).toMatchObject({ field: 'useLast', code: 'consent_required' })
    expect(rememberTikTokSettings).not.toHaveBeenCalled()
  })

  it('refuses useLast mixed with other answers', async () => {
    const outcome = (await dispatch({ useLast: true, userConsented: true, privacyLevel: 'SELF_ONLY' })) as Loose
    expect(outcome.ok).toBe(false)
    expect(outcome.refusal.problems[0].field).toBe('useLast')
  })

  it('refuses useLast when nothing usable is stored', async () => {
    const outcome = (await dispatch({ useLast: true, userConsented: true }, null)) as Loose
    expect(outcome.ok).toBe(false)
    expect(outcome.refusal.message).toContain('no last settings')
  })

  it('applies the last answers, re-checked, on yes', async () => {
    const outcome = (await dispatch({ useLast: true, userConsented: true })) as Loose
    expect(outcome.ok).toBe(true)
    expect(outcome.platformMetadata.acc_tt).toMatchObject({ privacyLevel: 'PUBLIC_TO_EVERYONE', allowComments: true, allowDuet: false })
    expect(rememberTikTokSettings).toHaveBeenCalledWith('acc_tt', outcome.platformMetadata.acc_tt, 'video')
  })

  it('remembers explicit answers for the next post', async () => {
    const answers = {
      privacyLevel: 'SELF_ONLY',
      allowComment: false,
      allowDuet: false,
      allowStitch: false,
      commercialContent: { enabled: false },
      userConsented: true,
    }
    const outcome = (await dispatch(answers)) as Loose
    expect(outcome.ok).toBe(true)
    expect(rememberTikTokSettings).toHaveBeenCalledWith('acc_tt', expect.objectContaining({ privacyLevel: 'SELF_ONLY' }), 'video')
  })
})

describe('creator unavailable (#3047)', () => {
  async function refusal(error: Error, action?: 'publish' | 'schedule') {
    ;(loadTikTokCreatorInfo as jest.Mock).mockRejectedValue(error)
    const outcome = await resolveTikTokDispatch({
      postId: 'p1',
      post,
      workspaceId: 'ws1',
      settings: { useLast: true, userConsented: true },
      caller: 'mcp',
      account: { platform: 'tiktok', tiktokLastSettings: STORED },
      action,
    })
    expect(outcome).toMatchObject({ ok: false, refusal: { error: 'tiktok_creator_unavailable' } })
    if (outcome.ok) throw new Error('unreachable')
    return String(outcome.refusal.nextStep)
  }

  it('a publish hit by TikTok\'s daily cap is scheduled for tomorrow, settings kept', async () => {
    const next = await refusal(new TikTokCreatorInfoError('cap', 200, 'daily_cap'), 'publish')
    expect(next).toMatch(/Schedule the post for tomorrow/)
    expect(next).toMatch(/not about the TikTok settings: do not change them/)
  })

  it('a schedule is retried, never told to schedule what it is already scheduling', async () => {
    const next = await refusal(new TikTokCreatorInfoError('cap', 200, 'daily_cap'), 'schedule')
    expect(next).toMatch(/Try this schedule again tomorrow/)
    expect(next).not.toMatch(/Schedule the post/)
  })

  it('a rate limit (30 schedules in three minutes) waits minutes and batches the calls', async () => {
    const next = await refusal(new TikTokCreatorInfoError('slow down', 429, 'rate_limited'), 'schedule')
    expect(next).toMatch(/Wait a few minutes/)
    expect(next).toMatch(/one call \(post_ids or schedules\)/)
    expect(next).toMatch(/do not change them/)
  })

  it('a rejected token is a reconnect, not a retry', async () => {
    const next = await refusal(new TikTokCreatorInfoError('bad token', 401, 'reconnect'), 'publish')
    expect(next).toMatch(/needs reconnecting/)
  })

  it('anything else is TikTok not answering: later, settings kept', async () => {
    const next = await refusal(new Error('socket hang up'), 'publish')
    expect(next).toMatch(/Schedule the post for later/)
    expect(next).toMatch(/do not change them/)
  })
})

describe('creator info failures carry their kind', () => {
  const account = { accessToken: 't', accountName: 'Iker' } as never
  const answer = (status: number, code: string) =>
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: { code, message: code } }), { status }))

  it.each([
    [200, 'spam_risk_too_many_posts', 'daily_cap'],
    [200, 'reached_active_user_cap', 'daily_cap'],
    [200, 'spam_risk_user_banned_from_posting', 'blocked'],
    [429, 'rate_limit_exceeded', 'rate_limited'],
    [401, 'access_token_invalid', 'reconnect'],
    [500, 'internal_error', 'unavailable'],
  ])('%s %s is %s', async (status, code, kind) => {
    answer(status, code)
    await expect(fetchTikTokCreatorInfo(account)).rejects.toMatchObject({ kind })
  })
})
