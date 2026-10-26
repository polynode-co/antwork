import { firstAccountIntent, firstAccountPromptKey } from '@/lib/connections/first-account-prompt'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * The first-account step hands the user back to their AI with the next step in
 * the chat: connect an account when there is none, otherwise draft the first
 * post for the one just connected, asking for the media it cannot publish
 * without.
 */
describe('firstAccountIntent', () => {
  it('asks to connect from the chat when nothing is connected yet', () => {
    expect(firstAccountIntent(null)).toEqual({ kind: 'connect' })
    expect(firstAccountPromptKey(firstAccountIntent(null))).toBe('connectPrompt')
  })

  it.each([
    ['instagram', 'postPromptMedia'],
    ['pinterest', 'postPromptMedia'],
    ['tiktok', 'postPromptVideo'],
    ['youtube', 'postPromptVideo'],
    ['linkedin', 'postPrompt'],
    ['x', 'postPrompt'],
    ['threads', 'postPrompt'],
  ] as const)('drafts the first %s post with %s', (platform, key) => {
    const intent = firstAccountIntent(platform)

    expect(intent.kind).toBe('first_post')
    expect(firstAccountPromptKey(intent)).toBe(key)
  })

  it.each([
    ['en', en],
    ['es', es],
  ])('every prompt key exists in %s and names Antwork', (_locale, messages) => {
    const handoff = (messages.firstAccount as { handoff: Record<string, string> }).handoff
    for (const key of ['connectPrompt', 'postPrompt', 'postPromptMedia', 'postPromptVideo']) {
      expect(handoff[key]).toContain('Antwork')
    }
  })
})
