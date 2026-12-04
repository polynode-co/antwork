/**
 * #3310: on a phone, a TikTok draft with no audience kept Schedule enabled and
 * the server refused it (`tiktok_privacy_required`, four taps, four 400s).
 * Schedule now waits while nothing chosen can go out, the screen says to pick
 * who can see the video, and its button opens that account's settings.
 */
// The component file pulls ESM-only UI packages Jest does not transform, so
// these read its source, as the other compose checks do.
import { readFileSync } from 'fs'
import { join } from 'path'

describe('the phone does not send what the server refuses', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  const mobile = read('src/components/workspace/compose/mobile-compose.tsx')
  const canvas = read('src/components/workspace/compose-canvas.tsx')
  const en = JSON.parse(read('src/messages/en.json')).compose.mobile
  const es = JSON.parse(read('src/messages/es.json')).compose.mobile

  it('marks a TikTok account held for its audience, media first', () => {
    expect(mobile).toContain('needsAudience: !needsMedia && audienceMissing.has(account.id)')
  })

  it('ships the new copy in both locales', () => {
    for (const key of ['needsAudience', 'needsAudienceHint', 'chooseAudience', 'nothingSendable']) {
      expect(en[key]).toBeTruthy()
      expect(es[key]).toBeTruthy()
    }
  })

  it('disables Schedule when every chosen account is blocked, and offers the audience instead', () => {
    expect(mobile).toContain('const nothingSendable = hasTargets && sendable.length === 0')
    expect(mobile).toContain('disabled={!hasTargets || nothingSendable || Boolean(sendBlockedReason)}')
    expect(mobile).toContain("t('chooseAudience')")
  })

  it("holds the schedule sheet's button with the reason", () => {
    expect(mobile).toContain('disabled={!chosenLabel || past || submitting || Boolean(blockedReason)}')
    expect(canvas).toContain('blockedReason={mobileScheduleBlockedReason}')
    expect(canvas).toContain('if (mobileScheduleBlockedRef.current) {')
  })

  it('reads the audience from the same server verdict as the checks, and opens its settings', () => {
    expect(canvas).toContain('serverReadiness?.[id]?.settingsRequired')
    expect(canvas).toContain("setOptionsFocus({ accountId, field: 'tiktok-audience', id: Date.now() })")
    expect(canvas).toContain('onChooseAudience={isReadOnly ? undefined : chooseAudience}')
  })
})
