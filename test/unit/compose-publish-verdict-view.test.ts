/**
 * The validation bar's four send checks come from the server's send verdict
 * (`publish-verdict.ts`, read by `publish-verdict-view.ts`): empty text, the
 * Pinterest board, TikTok's paid-partnership rule and creator cap, the daily
 * cap. The bar's own copies of those rules are gone; only the TikTok cap keeps
 * a browser measure, for what the server could not measure.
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
      tiktokVideoChecked: false,
      dailyCap: null,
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
    const start = canvas.indexOf('<ValidationBar')
    const barProps = canvas.slice(start, canvas.indexOf('/>', start))
    expect(barProps).toContain('serverReadiness={serverReadiness}')
    expect(barProps).not.toContain('pinterestBoardIds')
    expect(barProps).not.toContain('limits=')
  })

  it("keeps the TikTok cap's browser measure only where the server did not measure", () => {
    expect(bar).toContain('!send.tiktokVideoChecked && maxSec > 0 && longestVideoSec > 0')
  })
})
