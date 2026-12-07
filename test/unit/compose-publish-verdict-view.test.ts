/**
 * The validation bar's four send checks come from the server's send verdict
 * (`publish-verdict.ts`, read by `publish-verdict-view.ts`): empty text, the
 * Pinterest board, TikTok's paid-partnership rule and creator cap, the daily
 * cap. The bar's own copies of those rules are gone; only the TikTok cap keeps
 * a browser measure, for a video whose length the library does not hold. The
 * verdict is live (`/api/posts/check`), and TikTok's publisher-only rules
 * block Post and Schedule.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { publishVerdictView } from '@/components/workspace/compose/publish-verdict-view'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'

const verdict = (over: Partial<PublishVerdict> = {}): PublishVerdict => ({
  blockers: [],
  dailyCap: null,
  tiktokVideoChecked: false,
  ...over,
})
const cap = (limit: number, left: number) => ({
  limit,
  windowHours: 24 as const,
  tier: 'free' as const,
  publishedLast24h: limit - left,
  scheduledNext24h: 0,
  remaining: left,
  leftNext24h: left,
})

describe('publishVerdictView', () => {
  it('says nothing without a verdict', () => {
    expect(publishVerdictView(null)).toEqual({
      textRequired: false,
      pinterestNoBoard: false,
      tiktok: null,
      videoUnsupported: null,
      mediaFile: null,
      videoTooLong: null,
      x: null,
      xWarning: null,
      youtubeExtrasSkipped: [],
      tiktokVideoChecked: false,
      dailyCap: null,
    })
  })

  it('carries the X ceiling warning as a notice (#2725)', () => {
    const xWarning = { level: 'near' as const, used: 120, ceiling: 150, creditsOnSale: true, postCredits: 0, resetsAt: '2026-12-01T00:00:00.000Z', message: '' }
    expect(publishVerdictView(verdict({ blockers: [], xWarning })).xWarning).toEqual({
      level: 'near', used: 120, ceiling: 150, creditsOnSale: true, postCredits: 0, resetsAt: '2026-12-01T00:00:00.000Z',
    })
  })

  it('reads the X plan rules, the Free link rule first', () => {
    expect(publishVerdictView(verdict({ blockers: [{ code: 'x_link_requires_paid' }] })).x).toEqual({ problem: 'links_need_paid' })
    expect(publishVerdictView(verdict({ blockers: [{ code: 'x_fair_use_reached', limit: 300, used: 300 }] })).x).toEqual({
      problem: 'fair_use',
      limit: 300,
      used: 300,
    })
    expect(publishVerdictView(verdict({ blockers: [{ code: 'x_link_credits_needed', limit: 5, used: 5 }] })).x).toEqual({
      problem: 'link_credits',
      limit: 5,
    })
  })

  it('reads a plan with no X posts included (a lifetime plan, #2878) as needing X credits', () => {
    expect(publishVerdictView(verdict({ blockers: [{ code: 'x_fair_use_reached', limit: 0, used: 0 }] })).x).toEqual({
      problem: 'credits_only',
    })
    expect(publishVerdictView(verdict({ blockers: [{ code: 'x_link_credits_needed', limit: 0, used: 0 }] })).x).toEqual({
      problem: 'credits_only',
    })
  })

  it('reads each verdict by its code', () => {
    const view = publishVerdictView(verdict({
      blockers: [{ code: 'text_required' }, { code: 'pinterest_board_required' }],
    }))
    expect(view.textRequired).toBe(true)
    expect(view.pinterestNoBoard).toBe(true)
  })

  it("puts the TikTok video's length before paid partnership, with the server's figures", () => {
    const view = publishVerdictView(verdict({
      blockers: [
        { code: 'tiktok_branded_not_private' },
        { code: 'tiktok_video_too_long', durationSeconds: 95, maxDurationSeconds: 60 },
      ],
      tiktokVideoChecked: true,
    }))
    expect(view.tiktok).toEqual({ code: 'video_too_long', maxSeconds: 60, actualSeconds: 95 })
    expect(view.tiktokVideoChecked).toBe(true)
    expect(publishVerdictView(verdict({ blockers: [{ code: 'tiktok_branded_not_private' }] })).tiktok)
      .toEqual({ code: 'branded_not_private' })
  })

  it("shows the daily cap from the server's reading", () => {
    expect(publishVerdictView(verdict({ dailyCap: cap(15, 0) })).dailyCap).toEqual({ left: 0, limit: 15, level: 'full' })
    expect(publishVerdictView(verdict({ dailyCap: cap(15, 2) })).dailyCap?.level).toBe('low')
    expect(publishVerdictView(verdict({ dailyCap: cap(15, 12) })).dailyCap?.level).toBe('ok')
  })

  it('a refusal it has no wording for blocks nothing it would misname', () => {
    const view = publishVerdictView(verdict({ blockers: [{ code: 'media_required' }] }))
    expect(view).toMatchObject({ textRequired: false, pinterestNoBoard: false, tiktok: null })
  })
})

describe('the validation bar reads the send verdict, not its own rules', () => {
  const bar = readFileSync(join(process.cwd(), 'src/components/workspace/compose/validation-bar.tsx'), 'utf8')
  const canvas = readFileSync(join(process.cwd(), 'src/components/workspace/compose-canvas.tsx'), 'utf8')

  it('uses publishVerdictView for the four checks', () => {
    expect(bar).toContain('publishVerdictView(server?.publish)')
    expect(bar).toContain('send.textRequired')
    expect(bar).toContain('send.pinterestNoBoard')
    expect(bar).toContain("send.tiktok?.code === 'branded_not_private'")
    expect(bar).toContain('publishVerdictView(serverReadiness[validation.platformId]?.publish).dailyCap')
  })

  it('has no client copy of the empty-text, board, paid-partnership or daily-cap rules', () => {
    expect(bar).not.toContain('isTextRequired')
    expect(bar).not.toMatch(/\.trim\(\)\.length === 0/)
    expect(bar).not.toContain('pinterestBoardIds')
    expect(bar).not.toContain("t('pinterestBoardRequired')")
    expect(bar).not.toContain("'branded_not_private' ?")
    expect(bar).not.toContain('dailyCapView(')
    expect(bar).not.toContain('limits?:')
    // The canvas no longer fetches limits for the bar.
    expect(canvas).not.toContain('useWorkspaceLimits')
    const start = canvas.indexOf('useComposeValidation({')
    expect(start).toBeGreaterThan(-1)
    const barProps = canvas.slice(start, canvas.indexOf('})', start))
    expect(barProps).toContain('serverReadiness,')
    expect(barProps).not.toContain('pinterestBoardIds')
    expect(barProps).not.toContain('limits=')
  })

  it("keeps the TikTok cap's browser measure only where the server did not measure", () => {
    expect(bar).toContain('!send.tiktokVideoChecked && maxSec > 0 && longestVideoSec > 0')
  })
})

describe('the live verdict reaches the bar and the send buttons', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  const bar = read('src/components/workspace/compose/validation-bar.tsx')
  const send = read('src/components/workspace/compose/compose-send-button.tsx')
  const mobile = read('src/components/workspace/compose/mobile-compose.tsx')
  const canvas = read('src/components/workspace/compose-canvas.tsx')
  const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')

  it("has no client copy of the TikTok audience rule: the audience is the server's", () => {
    expect(bar).not.toContain('tiktokConfigProblems(tiktokConfigs[platformId], null)')
    expect(bar).toContain('const privacyMissing = Boolean(server?.settingsRequired)')
  })

  it('uses the text verdicts only from an answer for this exact text', () => {
    expect(bar).toContain('const textServer = server?.textCurrent ? server : undefined')
    expect(bar).toContain('textValidation.valid = !textServer.chars.overLimit')
  })

  it("blocks Post and Schedule while TikTok's publisher-only rules stand", () => {
    expect(bar).toContain('sendBlock = Boolean(tooLong || send.tiktok || picture)')
    expect(bar).toContain("t('sendBlocked'")
    // The desktop send (Schedule or Post now, in the top bar), with the bar's
    // message as the reason.
    expect(send).toContain('nothingSendable || Boolean(sendBlockedReason)')
    expect(send).toContain('if (sendBlockedReason) return sendBlockedReason')
    // The phone's bar, both buttons.
    expect(mobile).toContain('disabled={!hasTargets || nothingSendable || Boolean(sendBlockedReason)}')
    expect(mobile).toContain('sendable.length === 0 || Boolean(sendBlockedReason)}')
    // Wired from the checks to the send button, and every other way in is guarded.
    expect(canvas).toContain('onSendBlockChange: setSendBlockedReason')
    expect(canvas).toContain('toast.error(sendBlockedReasonRef.current)')
    expect(canvas).toContain('sendBlockedReason={sendBlockedReason}')
  })

  it('the page checks the post on screen, not only what was saved', () => {
    expect(page).toContain('createPostChecker(')
    expect(page).toContain('postChecker.request(workspaceId, checkTargets, { answered })')
    expect(page).toContain('liveReadiness(serverAnswers, checkTargets)')
  })
})
