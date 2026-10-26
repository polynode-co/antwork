import { CONNECT_PLATFORMS, parseConnectIntent } from '@/lib/connections/connect-intent'
import { welcomeEn, welcomeEs } from '@/lib/emails/lifecycle/welcome'

describe('connect intent', () => {
  it('accepts only platforms that have a connect route', () => {
    for (const p of CONNECT_PLATFORMS) expect(parseConnectIntent(p)).toBe(p)
    expect(parseConnectIntent('mastodon')).toBe('mastodon')
    expect(parseConnectIntent('reddit')).toBeNull()
    expect(parseConnectIntent('../admin')).toBeNull()
    expect(parseConnectIntent(null)).toBeNull()
  })

  it('the welcome email links every platform through login to /home?connect=', () => {
    for (const [email, login] of [
      [welcomeEn, 'https://antwork.io/login'],
      [welcomeEs, 'https://antwork.io/es/login'],
    ] as const) {
      for (const p of CONNECT_PLATFORMS) {
        expect(email.html).toContain(
          `${login}?returnUrl=${encodeURIComponent(`/home?connect=${p}`)}`
        )
        expect(email.html).toContain(`https://antwork.io/email/platforms/${p}.png`)
      }
    }
  })
})
