import { connectAbandoned } from '@/lib/emails/lifecycle/connect-abandoned'

/**
 * The connect-abandoned email restarts the connect the reader gave up on, and
 * tells Instagram readers the account type Instagram requires.
 */
describe('connect-abandoned email', () => {
  it('restarts the connect for the event platform, in both languages', () => {
    for (const body of [connectAbandoned.html, connectAbandoned.text]) {
      expect(body).toContain('https://antwork.io/home?connect={{ event.properties.platform }}&')
      expect(body).toContain('https://antwork.io/es/home?connect={{ event.properties.platform }}&')
      // `/home` handles `?to=` first and drops `connect`, so the two never mix.
      expect(body).not.toContain('to=connections')
    }
  })

  it('names the platform in the subject', () => {
    expect(connectAbandoned.subject).toContain('Finish connecting your {{ event.properties.platform')
    expect(connectAbandoned.subject).toContain('Termina de conectar tu {{ event.properties.platform')
  })

  it('tells Instagram readers they need a Professional account, in both languages', () => {
    for (const body of [connectAbandoned.html, connectAbandoned.text]) {
      expect(body).toContain("{% if event.properties.platform == 'instagram' %}")
      expect(body).toContain('Professional account (Business or Creator)')
      expect(body).toContain('cuentas profesionales (de empresa o de creador)')
      // Business Login for Instagram needs no Facebook Page (platform-rules.json connectRequirements).
      expect(body).not.toContain('link it to your Facebook Page')
      expect(body).not.toContain('vincúlala a tu página de Facebook')
      expect(body).not.toContain('&#39;instagram')
    }
  })

  it("tells TikTok readers TikTok's web log-in is the usual wall, in both languages (#3547)", () => {
    for (const body of [connectAbandoned.html, connectAbandoned.text]) {
      expect(body).toContain("{% elsif event.properties.platform == 'tiktok' %}")
      expect(body).toContain('log in at tiktok.com in your browser first')
      expect(body).toContain('inicia sesión primero en tiktok.com en tu navegador')
      // Every other platform still gets the plain retry.
      expect(body).toContain('a sign-in window closed early')
      expect(body).not.toContain('&#39;tiktok')
    }
  })

  it('writes to the draft workflow step', () => {
    expect(connectAbandoned.target).toEqual({
      kind: 'hog_flow_action',
      id: '01a153c5-ed64-0000-d26e-775dcb280a55',
      actionId: 'email_finish_connect',
    })
  })
})
