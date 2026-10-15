import { aiChatUrl } from '@/lib/ai-chat-url'
import { isAutopilotClient, managerRunPrompt, managerSetupPrompt } from '@/lib/manager/manager-prompt'
import { resolveMcpClient } from '@/lib/mcp-install'

describe('which AI the manager is set up in', () => {
  it('tells Claude Code from claude.ai by surface, not by the shared name "Claude"', () => {
    expect(resolveMcpClient({ clientName: 'Claude', surface: 'claude_code' })?.id).toBe('claude-code')
    expect(resolveMcpClient({ clientName: 'Claude', surface: 'claude_web' })?.id).toBe('claude-desktop')
    expect(resolveMcpClient({ clientName: 'Claude', surface: null })?.id).toBe('claude-desktop')
    expect(resolveMcpClient({ clientName: 'ChatGPT', surface: 'unknown' })?.id).toBe('chatgpt')
  })

  it('runs by itself only where the app can schedule', () => {
    expect(isAutopilotClient('claude-desktop')).toBe(true)
    expect(isAutopilotClient('claude-code')).toBe(true)
    expect(isAutopilotClient('chatgpt')).toBe(false)
    expect(isAutopilotClient('codex')).toBe(false)
  })

  it('sets Claude Code up with /schedule', () => {
    const p = managerSetupPrompt({ days: ['monday'], time: '09:00', budget: 12 }, 'en', 'claude-code')
    expect(p).toMatch(/^\/schedule Create a routine named "Antwork manager" that runs every Monday at 09:00/)
  })

  it('gives every other AI a one-off run for the coming week', () => {
    const p = managerRunPrompt({ days: ['monday'], budget: 10 }, 'en')
    expect(p).toMatch(/^Run my Antwork manager once, now/)
    expect(p).toMatch(/Create 10 drafts in total for the next 7 days/)
    expect(aiChatUrl('chatgpt', p)).toMatch(/^https:\/\/chatgpt\.com\/\?q=/)
    expect(aiChatUrl('codex', p)).toBeNull()
  })
})
