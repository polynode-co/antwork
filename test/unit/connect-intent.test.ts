import fs from 'fs'
import path from 'path'
import { CONNECT_PLATFORMS, parseConnectIntent, parseReconnectTarget } from '@/lib/connections/connect-intent'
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

  it('takes a reconnect target only as a plain document id', () => {
    expect(parseReconnectTarget('AbC123_x-9')).toBe('AbC123_x-9')
    for (const bad of ['', null, undefined, 'a/b', '../x', 'a?b', 'a&b', 'a b', 'x'.repeat(129)]) {
      expect(parseReconnectTarget(bad)).toBeNull()
    }
  })

  // An expired reconnect link (`connect-auth.ts`) adds `?reconnect=<id>`; the
  // page restarts it as that account's reconnect, only for an account of this
  // workspace on that platform, and through the reauthenticate route.
  it('Connections restarts an expired reconnect link as the reconnect it was', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
    const effect = src.slice(src.indexOf('const connectIntentRef = useRef(false)'))
    expect(effect).toContain('parseReconnectTarget(searchParams.get(RECONNECT_PARAM))')
    expect(effect).toContain('account.id === reconnectId && account.platform === platform')
    expect(effect).toContain('cleanParams.delete(RECONNECT_PARAM)')
    const reconnect = effect.indexOf('handleReauthenticateAccount(')
    expect(reconnect).toBeGreaterThan(-1)
    expect(reconnect).toBeLessThan(effect.indexOf('setInstagramCheckOpen(true)'))
    expect(reconnect).toBeLessThan(effect.indexOf('void handleConnect(platform)'))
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
