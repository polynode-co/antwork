import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { connectedAiNoDraft } from '@/lib/emails/lifecycle/connected-ai-no-draft'
import { connectedAiNoAccount } from '@/lib/emails/lifecycle/connected-ai-no-account'

/**
 * The activation prompts used to say LinkedIn to everyone, whatever they connected. The
 * no-draft email names the
 * platform they connected, falling back to "social"; the no-account email
 * names none, because there is none yet.
 */
describe('activation email prompts', () => {
  it('name the connected platform in Liquid, unescaped, in both parts', () => {
    for (const body of [connectedAiNoDraft.html, connectedAiNoDraft.text]) {
      expect(body).toContain("{{ person.properties.last_connected_platform | default: 'social'")
      expect(body).not.toContain('PLATFORMNAMESLOT')
      expect(body).not.toContain('&#39;social')
    }
  })

  it('hardcode no platform in any prompt', () => {
    for (const email of [connectedAiNoDraft, connectedAiNoAccount]) {
      expect(email.text).not.toMatch(/LinkedIn post/)
    }
  })
})

/**
 * Each of these workflows has one email step, so the language is decided
 * inside it on `person.properties.locale`. Welcome has a step per language.
 */
describe('single-step lifecycle emails', () => {
  // `admin-notice` and `payment-alert` are addressed to Iker, in English: no locale to branch on.
  const internal = new Set(['admin-notice', 'payment-alert'])
  const singleStep = LIFECYCLE_EMAILS.filter((email) => !email.key.startsWith('welcome-') && !internal.has(email.key))

  it.each(singleStep.map((email) => [email.key, email] as const))('%s branches on locale everywhere', (_key, email) => {
    for (const part of [email.subject, email.preheader, email.html, email.text]) {
      expect(part).toContain("{% if person.properties.locale == 'es' %}")
    }
    expect(email.html).not.toMatch(/PREHEADERSLOT|UNSUBSCRIBELABELSLOT/)
    // A note from Iker signs off as him; a notice from Antwork or billing does not
    // (antwork.pen "Emails v2 · Map", 2026-11-12).
    if (email.sender === 'iker') {
      expect(email.text).toContain('Fundador @ antwork')
      expect(email.text).toContain('Founder @ antwork')
    } else {
      expect(email.text).not.toContain('Founder @ antwork')
    }
  })
})
