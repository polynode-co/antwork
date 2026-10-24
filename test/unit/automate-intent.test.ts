import { automateConnectIntent, loginHrefFor } from '@/lib/connections/automate-intent'

describe('automateConnectIntent', () => {
  it('reads the platform off a leaf page', () => {
    expect(automateConnectIntent('/automate/claude/instagram')).toBe('instagram')
    expect(automateConnectIntent('/automate/claude-desktop/instagram')).toBe('instagram')
    expect(automateConnectIntent('/automate/chatgpt/x/')).toBe('x')
  })

  it('ignores the index, hub and any other page', () => {
    expect(automateConnectIntent('/automate')).toBeNull()
    expect(automateConnectIntent('/automate/claude')).toBeNull()
    expect(automateConnectIntent('/socials/instagram')).toBeNull()
    expect(automateConnectIntent('/')).toBeNull()
    expect(automateConnectIntent(null)).toBeNull()
  })

  it('only ever names a platform on the connect allowlist', () => {
    expect(automateConnectIntent('/automate/claude/mastodon')).toBe('mastodon')
    expect(automateConnectIntent('/automate/claude/reddit')).toBeNull()
    expect(automateConnectIntent('/automate/claude/..')).toBeNull()
    expect(automateConnectIntent('/automate/claude/instagram/extra')).toBeNull()
    expect(automateConnectIntent('/automate/claude/https:%2F%2Fevil.com')).toBeNull()
  })
})

describe('loginHrefFor', () => {
  it('carries the platform through /login to /home as a relative returnUrl', () => {
    const href = loginHrefFor('/automate/claude/instagram')
    expect(href).toBe('/login?returnUrl=%2Fhome%3Fconnect%3Dinstagram')
    const returnUrl = new URLSearchParams(href.split('?')[1]).get('returnUrl')
    expect(returnUrl).toBe('/home?connect=instagram')
  })

  it('is the plain /login everywhere else', () => {
    expect(loginHrefFor('/pricing')).toBe('/login')
    expect(loginHrefFor('/automate/claude/reddit')).toBe('/login')
  })
})
