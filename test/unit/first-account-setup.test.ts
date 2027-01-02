import { readFileSync } from 'fs'
import { join } from 'path'
import {
  FIRST_ACCOUNT_SETUP_TTL_MS,
  FROM_CONSENT_PARAM,
  clearFirstAccountSetup,
  connectedPlatformFromSuccess,
  firstAccountPath,
  markFirstAccountSetup,
  parseNetworks,
  parseSetupClient,
  readFirstAccountSetup,
} from '@/lib/connections/first-account-setup'

// The helper reads `window.sessionStorage`; jsdom is not installed here, so a
// minimal in-memory one stands in for the tab.
const store = new Map<string, string>()
const sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
}
;(globalThis as unknown as { window: unknown }).window = { sessionStorage }

describe('first-account setup', () => {
  beforeEach(() => sessionStorage.clear())

  it('accepts client names and refuses anything else from the URL', () => {
    expect(parseSetupClient('Claude')).toBe('Claude')
    expect(parseSetupClient('  ChatGPT ')).toBe('ChatGPT')
    expect(parseSetupClient('Claude Code (antwork)')).toBe('Claude Code (antwork)')
    expect(parseSetupClient('<script>')).toBeNull()
    expect(parseSetupClient('https://evil.example')).toBeNull()
    expect(parseSetupClient('x'.repeat(41))).toBeNull()
    expect(parseSetupClient('')).toBeNull()
    expect(parseSetupClient(null)).toBeNull()
  })

  it('builds the step path, with the connected platform when there is one', () => {
    expect(firstAccountPath('Claude')).toBe('/setup/first-account?client=Claude')
    expect(firstAccountPath('Claude Code', 'instagram')).toBe(
      '/setup/first-account?client=Claude+Code&connected=instagram'
    )
    expect(firstAccountPath('Claude', undefined, 'checkout_cancelled')).toBe(
      '/setup/first-account?client=Claude&notice=checkout_cancelled'
    )
  })

  it('remembers the client for this tab until it goes stale or is cleared', () => {
    const t0 = 1_000_000
    markFirstAccountSetup('Claude', t0)
    expect(readFirstAccountSetup(t0 + 60_000)).toBe('Claude')
    expect(readFirstAccountSetup(t0 + FIRST_ACCOUNT_SETUP_TTL_MS + 1)).toBeNull()
    clearFirstAccountSetup()
    expect(readFirstAccountSetup(t0 + 60_000)).toBeNull()
  })

  it('treats a corrupt marker as absent', () => {
    sessionStorage.setItem('antwork:first-account-setup', '{not json')
    expect(readFirstAccountSetup()).toBeNull()
  })

  it('reads the platform out of an OAuth success param', () => {
    expect(connectedPlatformFromSuccess('instagram_connected')).toBe('instagram')
    expect(connectedPlatformFromSuccess('linkedin_connected')).toBe('linkedin')
    expect(connectedPlatformFromSuccess('connect_duplicate')).toBeNull()
    expect(connectedPlatformFromSuccess(null)).toBeNull()
  })

  it('is forwarded by /home only after the account is settled, and by /workspace/new', () => {
    // Opening the step directly would let AuthGuard bounce a seconds-old
    // account to /home, which then drops it. Both hops must carry `setup`.
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    const home = read('src/app/[locale]/(app)/home/page.tsx')
    expect(home.indexOf('activate-free-plan')).toBeLessThan(home.indexOf('router.replace(firstAccountPath('))
    expect(home).toContain('carry.set(SETUP_PARAM')
    expect(read('src/app/[locale]/(app)/workspace/new/page.tsx')).toContain('firstAccountPath(setupClient, undefined, undefined, undefined, true, parseNetworks(')
    // The consent page opens the tab through /home, never the step itself.
    const consent = read('src/app/[locale]/(public)/oauth/consent/consent-screen.tsx')
    expect(consent).toContain('/home?${SETUP_PARAM}=')
    expect(consent).not.toContain('/setup/first-account')
  })

  it('marks the arrival from the consent hand-off, and only that one', () => {
    expect(firstAccountPath('Claude', undefined, undefined, undefined, true)).toBe(
      `/setup/first-account?client=Claude&${FROM_CONSENT_PARAM}=1`
    )
    expect(firstAccountPath('Claude')).not.toContain(`${FROM_CONSENT_PARAM}=`)
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    expect(read('src/app/[locale]/(app)/home/page.tsx')).toContain(
      'firstAccountPath(setupClient, undefined, undefined, undefined, true, parseNetworks('
    )
    // "Add another account" reopens the list without the mark, so it is never skipped.
    const step = read('src/app/[locale]/(app)/setup/first-account/page.tsx')
    expect(step).toContain('onClick={() => router.replace(firstAccountPath(client))}')
  })

  it('skips to the connected screen when an account already exists on that arrival', () => {
    // 2026-10-12: a user connected Instagram in another tab before finishing
    // Claude's connect, and was still asked to connect a first account.
    const step = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/setup/first-account/page.tsx'), 'utf8')
    const guard = step.slice(step.indexOf('if (!fromConsent || connected || hasPicker'))
    expect(guard.slice(0, 900)).toContain('isBillableAccount(d)')
    expect(guard.slice(0, 900)).toContain('router.replace(firstAccountPath(client, platform))')
  })

  it('re-checks for accounts when the consent tab comes back into view', () => {
    const consent = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/consent-screen.tsx'), 'utf8')
    expect(consent).toContain("window.addEventListener('focus', check)")
    expect(consent).toContain("document.addEventListener('visibilitychange', onVisible)")
  })

  it('never opens the step tab on a touch device, and keeps One Tap off the consent page there', () => {
    // On an iPhone (dev, 2026-10-10) the tab took over the connector's sign-in
    // view and Claude never received the hand-back. One Tap covered the page.
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    const consent = read('src/app/[locale]/(public)/oauth/consent/consent-screen.tsx')
    expect(consent).toContain('const offersSetupStep = needsFirstAccount && opensTabs')
    // `offersSetupStep` is false on a touch device, so the tab never opens there.
    expect(consent).toContain('if (!offersSetupStep || !(navigator.userActivation?.isActive ?? false)) return')
    const oneTap = read('src/components/auth/google-one-tap.tsx')
    expect(oneTap).toContain('isConsentRoute(window.location.pathname) && isTouchDevice()')
  })

  it('carries an account picker to the step', () => {
    expect(
      firstAccountPath('Claude', undefined, undefined, { select: 'linkedin', sessionId: 's1' })
    ).toBe('/setup/first-account?client=Claude&select=linkedin&sessionId=s1')
  })

  it('marks every connect that starts from a chat link, and only those', () => {
    // A `get_connection_urls` link skips our pages on the way out, so the
    // connect route is the one place that can say where the user came from.
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    for (const p of ['facebook', 'instagram', 'linkedin', 'pinterest', 'threads', 'tiktok', 'x', 'youtube']) {
      expect(read(`src/app/api/socials/${p}/connect/route.ts`)).toMatch(
        // `return` directly, or wrapped (Facebook adds its login-type cookie).
        /return (markConnectLoginType\(\s*)?markConnectOrigin\(NextResponse\.redirect\(authUrl(\.toString\(\))?\), connectOriginFor\(surface, searchParams\)\)/
      )
    }
    const connections = read('src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx')
    // Mid-flow the picker is forwarded, never opened behind the full app.
    expect(connections).toContain('if (inFinishFlow) return')
    expect(connections).toContain('clearMcpConnectOrigin()')
  })

  it('notices a connect abandoned from the step and says why, Instagram first', () => {
    // A provider screen left without finishing comes back to the step with no
    // outcome, which used to look exactly like a first visit.
    const step = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/setup/first-account/page.tsx'), 'utf8')
    const effect = step.slice(step.indexOf('const abandonCheckedRef'), step.indexOf('const abandonCheckedRef') + 1400)
    expect(effect).toContain("if (connected || selectParam || searchParams.get('notice')) {")
    expect(effect).toContain('clearPendingConnect()')
    expect(effect).toContain('const pending = takeAbandonedConnect()')
    expect(effect).toMatch(
      /trackEvent\(EVENTS\.SOCIAL_CONNECT_ABANDONED, \{\s*platform: pending\.platform,\s*seconds_away: pending\.secondsAway,\s*surface: 'first_account',[^}]*metaConnectDeviceProps\(pending\.platform, browserConnectDevice\(searchParams\.get\('client'\)\)\),\s*\}\)/
    )
    // Instagram reopens its own question as "sent you back", and asks it again
    // next time, instead of a status line nobody acted on.
    expect(effect).toMatch(/if \(platform === 'instagram'\) \{\s*forgetInstagramConfirmed\(\)\s*setInstagramCheckOpen\(true\)/)
    expect(step).toContain("returned={abandoned === 'instagram'}")
    expect(step).toContain("abandoned && abandoned !== 'instagram'")
    expect(step).toContain("t('pick.abandoned'")
  })

  it('reopens the Instagram question on Connections when Instagram sent the user back', () => {
    const tab = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
    const branch = tab.slice(tab.indexOf("if (abandoned.platform === 'instagram') {"), tab.indexOf('} else {', tab.indexOf("if (abandoned.platform === 'instagram') {")))
    expect(branch).toContain('forgetInstagramConfirmed();')
    expect(branch).toContain('setInstagramReturned(true);')
    expect(branch).toContain('setInstagramCheckOpen(true);')
    expect(tab).toContain('returned={instagramReturned}')
  })

  it('counts the hand-off back to the AI from the step, link or copy', () => {
    const step = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/setup/first-account/page.tsx'), 'utf8')
    const handoff = readFileSync(join(process.cwd(), 'src/components/onboarding/ai-handoff.tsx'), 'utf8')
    expect(handoff).toContain("activation.aiFirstPromptCopied(clientId ?? 'other', {")
    expect(step).toContain('surface="first_account"')
    expect(handoff).toContain("onClick={() => void copy('open_app')}")
  })

  it('asks the Instagram question before a ?connect=instagram auto-start, as the button does', () => {
    // The auto-start called handleConnect directly, so a personal account went
    // straight to Instagram's refusal with nothing here to explain it.
    const tab = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
    const effect = tab.slice(tab.indexOf('const connectIntentRef'), tab.indexOf('const resumeCheckout'))
    // A reconnect target (`?reconnect=`) waits for the account list too, and
    // Facebook does for the Pages to keep ticked.
    expect(effect).toContain("if ((platform === 'instagram' || platform === 'facebook' || reconnectId) && accountsLoading) return;")
    const check = effect.indexOf("if (platform === 'instagram' && (hasInstagram || instagramCheckNeeded(false))) {")
    const start = effect.indexOf('void handleConnect(platform);')
    expect(check).toBeGreaterThan(-1)
    expect(start).toBeGreaterThan(check)
    expect(effect.slice(check, start)).toContain('setInstagramCheckOpen(true);')
    // A restart of a chat link keeps its origin through the web connect.
    expect(effect).toContain('chatOriginRef.current = readMcpConnectOrigin();')
    expect(tab).toContain("url.searchParams.set(CHAT_ORIGIN_PARAM, 'mcp');")
  })

  it('asks a workspace adding a second Instagram to log in with the other account', () => {
    // Instagram hands back the account the browser is logged into, so a second
    // one came back as the first or not at all (2026-11-07, four attempts).
    const tab = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
    const start = tab.slice(tab.indexOf('const startConnect'), tab.indexOf('const offeredPlatforms'))
    expect(start).toContain("if (platform === 'instagram' && (hasInstagram || instagramCheckNeeded(false))) {")
    expect(tab).toContain('another={hasInstagram}')
    expect(tab).toContain("void handleConnect('instagram', hasInstagram ? { switchAccount: true } : undefined);")
    const check = readFileSync(join(process.cwd(), 'src/components/socials/instagram-account-check.tsx'), 'utf8')
    expect(check).toContain('if (!returned && !another) rememberConfirmed();')
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8'))
      for (const key of ['anotherTitle', 'anotherBody', 'anotherReturnedBody', 'anotherProfessional', 'anotherContinue', 'anotherRetry']) {
        expect(messages.socials.instagramCheck[key]).toEqual(expect.any(String))
      }
    }
  })

  it('reads the outcome as it arrived, not after SocialsTab strips it', () => {
    // The chat-link flow waits for the AI client's name; by then SocialsTab had
    // removed `success` from the URL and the redirect never fired (2026-10-10).
    const connections = readFileSync(
      join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx'),
      'utf8'
    )
    expect(connections).toContain("searchParams.get('success') ?? arrival.success")
    expect(connections).toContain('setClientWaitOver(true), 2500')
  })
})

describe('networks picked on the consent page', () => {
  it('keeps real connect platforms, in order, once each', () => {
    expect(parseNetworks('linkedin,instagram,other,linkedin,nope')).toEqual(['linkedin', 'instagram'])
    expect(parseNetworks(null)).toEqual([])
  })

  it('rides on the step path only when there are some', () => {
    expect(firstAccountPath('Claude', undefined, undefined, undefined, true, ['linkedin', 'x'])).toBe(
      '/setup/first-account?client=Claude&from=1&networks=linkedin%2Cx'
    )
    expect(firstAccountPath('Claude', undefined, undefined, undefined, true, [])).toBe(
      '/setup/first-account?client=Claude&from=1'
    )
  })
})
