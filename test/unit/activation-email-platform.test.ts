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
