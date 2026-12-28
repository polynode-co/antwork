import { readFileSync } from 'fs'
import { join } from 'path'

// The consent page is a client component and jsdom is not installed here, so
// these read the source, like the other consent-page guards.
const consent = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/consent-screen.tsx'), 'utf8')
const between = (from: string, to: string) => consent.slice(consent.indexOf(from), consent.indexOf(to, consent.indexOf(from)))

describe('consent page: the hand-back after Allow', () => {
  it('hands back at once: nothing holds an approval (#3119, #3122)', () => {
    // Holding it (the onboarding questions until Continue, a 10-second
    // first-request wait) can lose the approval.
    const success = between('if (data.redirect_uri) {', "throw new Error(t('errorNoRedirect'))")
    expect(success).toContain('window.location.href = data.redirect_uri')
    expect(success.slice(0, success.indexOf('window.location.href = data.redirect_uri'))).not.toContain('return')
    for (const gone of ['HOLD_SECONDS', 'pendingRedirect', 'holdsForPrompt', 'afterQuestions', 'finishQuestions']) {
      expect(consent).not.toContain(gone)
    }
  })

  it('opens the first-account tab only where the browser allows it', () => {
    const tab = between('const openSetupTab = ', 'window.open(')
    expect(tab).toContain('if (!offersSetupStep || !(navigator.userActivation?.isActive ?? false)) return')
    const success = between('if (data.redirect_uri) {', "throw new Error(t('errorNoRedirect'))")
    expect(success.indexOf("if (action === 'approve') openSetupTab()")).toBeGreaterThan(-1)
    expect(success.indexOf('openSetupTab()')).toBeLessThan(success.indexOf('window.location.href'))
  })

  it('still counts copies of the first request where the redirect leaves the page open', () => {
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
})
