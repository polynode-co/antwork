import { CONNECT_PLATFORMS, parseConnectIntent } from '@/lib/connections/connect-intent'
import { welcomeEn, welcomeEs } from '@/lib/emails/lifecycle/welcome'
import { isGatedPlatform } from '@/lib/platforms/gated'

describe('connect intent', () => {
  it('accepts only platforms that have a connect route', () => {
    for (const p of CONNECT_PLATFORMS) expect(parseConnectIntent(p)).toBe(p)
    expect(parseConnectIntent('mastodon')).toBe('mastodon')
    expect(parseConnectIntent('reddit')).toBeNull()
    expect(parseConnectIntent('../admin')).toBeNull()
    expect(parseConnectIntent(null)).toBeNull()
  })

  // Every public platform: a gated one (src/lib/platforms/gated.ts) goes out to no one.
  it('the welcome email links every public platform through login to /home?connect=', () => {
    for (const [email, login] of [
      [welcomeEn, 'https://antwork.io/login'],
      [welcomeEs, 'https://antwork.io/es/login'],
    ] as const) {
      for (const p of CONNECT_PLATFORMS.filter((p) => !isGatedPlatform(p))) {
        expect(email.html).toContain(
          `${login}?returnUrl=${encodeURIComponent(`/home?connect=${p}`)}`
        )
        expect(email.html).toContain(`https://antwork.io/email/platforms/${p}.png`)
      }
    }
  })
})
