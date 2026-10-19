import { readFileSync } from 'fs'
import { join } from 'path'

// The consent page is a client component and jsdom is not installed here, so
// these read the source, like the other consent-page guards.
const consent = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/page.tsx'), 'utf8')
const between = (from: string, to: string) => consent.slice(consent.indexOf(from), consent.indexOf(to, consent.indexOf(from)))

describe('consent page: the first-request hold', () => {
  it('holds a desktop approval instead of handing back at once', () => {
    // was instant.
    expect(consent).toContain('const HOLD_SECONDS = 10')
    expect(consent).toContain("const holdsForPrompt = action === 'approve' && opensTabs")
    const success = between('if (data.redirect_uri) {', 'throw new Error(t(\'errorNoRedirect\'))')
    const hold = success.indexOf('if (holdsForPrompt) {')
    expect(hold).toBeGreaterThan(-1)
    expect(success.indexOf('setPendingRedirect(data.redirect_uri)')).toBeGreaterThan(hold)
    // The held branch returns before the navigation the touch path takes.
    expect(success.indexOf('return')).toBeLessThan(success.indexOf('window.location.href = data.redirect_uri'))
  })

  it('redirects immediately on a touch device', () => {
    // `opensTabs` is false on a touch device, so `holdsForPrompt` is too and
    // the success path falls through to the instant hand-back.
    expect(consent).toContain('const [opensTabs] = useState(() => !isTouchDevice())')
    const success = between('if (data.redirect_uri) {', 'throw new Error(t(\'errorNoRedirect\'))')
    expect(success).toContain('window.location.href = data.redirect_uri')
  })

  it('continues on its own when the countdown runs out', () => {
    const countdown = between('useEffect(() => {\n    if (!pendingRedirect || continuing) return', '}, [pendingRedirect, continuing, secondsLeft])')
    expect(countdown).toContain('if (secondsLeft <= 0) {\n      onHoldElapsed()')
    expect(countdown).toContain('setTimeout(() => setSecondsLeft((s) => s - 1), 1000)')
    expect(consent).toContain("const onHoldElapsed = useEffectEvent(() => continueToClient('timer'))")
    const cont = between('const continueToClient = ', 'const onHoldElapsed')
    expect(cont).toContain('window.location.href = target')
    // The tab is only tried where the browser allows it, never on a bare timer.
    expect(cont).toContain("trigger === 'click' || (navigator.userActivation?.isActive ?? false)")
  })

  it('navigates a held approval when the consent deadline passes', () => {
    const expiry = between('const timer = setTimeout(() => {', 'setCodeExpired(true)')
    expect(expiry.indexOf('if (heldRedirect.current) {')).toBeGreaterThan(-1)
    expect(expiry.indexOf('onHeldApprovalExpiring()')).toBeLessThan(expiry.indexOf('decisionInFlight.current || redirected.current'))
    expect(consent).toContain("const onHeldApprovalExpiring = useEffectEvent(() => continueToClient('expiry'))")
  })

  it('records the hold on the decision and counts copies of the first request', () => {
    expect(consent).toContain('held_for_prompt: holdsForPrompt,')
    expect(consent).toContain("activation.aiFirstPromptCopied(copyClientId, { surface: 'consent' })")
    expect(consent).toContain("const copyClientId = matchMcpClient(rawClientName)?.id ?? 'other'")
    // With nothing connected, the prompt asks the AI to connect an account first.
    expect(consent).toContain("needsFirstAccount ? t('firstPromptNoAccounts') : t('firstPromptExample')")
    // Same words as the install panel's prompt, in both locales.
    for (const locale of ['en', 'es']) {
      const m = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8'))
      expect(m.oauthConsent.firstPromptNoAccounts).toBe(m.aiNative.firstPrompt.prompt)
    }
  })

  it('respects reduced motion on the countdown bar', () => {
    expect(consent).toContain('motion-reduce:transition-none')
  })
})
