import { aiChatUrl } from '@/lib/ai-chat-url'

describe('aiChatUrl', () => {
  const prompt = 'Draft my next 3 posts & schedule them'
  it('opens Claude, ChatGPT, Claude Code and Cursor with the prompt in the chat', () => {
    expect(aiChatUrl('claude-desktop', prompt)).toBe(`https://claude.ai/new?q=${encodeURIComponent(prompt)}`)
    expect(aiChatUrl('chatgpt', prompt)).toBe(`https://chatgpt.com/?q=${encodeURIComponent(prompt)}`)
    expect(aiChatUrl('claude-code', prompt)).toMatch(/^claude-cli:\/\/open\?q=/)
    expect(aiChatUrl('cursor', prompt)).toMatch(/^cursor:\/\/anysphere\.cursor-deeplink\/prompt\?text=/)
  })
  it('has no link where the client cannot take one, so the caller copies instead', () => {
    for (const id of ['vscode', 'codex', 'gemini-cli', 'windsurf', 'openclaw', 'other'] as const) {
      expect(aiChatUrl(id, prompt)).toBeNull()
    }
  })
})
