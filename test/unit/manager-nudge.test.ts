import {
  emptyDayCount,
  isNudgeDue,
  localNow,
  managerOpenUrl,
  parseManagerNudge,
  parseOpenParams,
  runWindowDays,
} from '@/lib/manager/nudge'
import { aiChatUrl } from '@/lib/ai-chat-url'
import { isAutopilotClient, managerRunPrompt, managerSetupPrompt } from '@/lib/manager/manager-prompt'
import { resolveMcpClient } from '@/lib/mcp-install'

// Thursday 2026-10-15, 07:30 UTC = 09:30 in Madrid (CEST).
const NOW = Date.parse('2026-10-15T07:30:00Z')
const VALID = {
  days: ['thursday', 'monday'],
  time: '09:00',
  timeZone: 'Europe/Madrid',
  budget: 12,
  clientId: 'codex',
  workspaceId: 'ws_1',
  locale: 'es',
}

describe('reminder settings', () => {
  it('accepts valid settings and puts the days in week order', () => {
    expect(parseManagerNudge(VALID)?.days).toEqual(['monday', 'thursday'])
  })

  it('refuses anything off', () => {
    expect(parseManagerNudge({ ...VALID, days: [] })).toBeNull()
    expect(parseManagerNudge({ ...VALID, days: ['someday'] })).toBeNull()
    expect(parseManagerNudge({ ...VALID, time: '25:00' })).toBeNull()
    expect(parseManagerNudge({ ...VALID, timeZone: 'Mars/Olympus' })).toBeNull()
    expect(parseManagerNudge({ ...VALID, budget: 1000 })).toBeNull()
    expect(parseManagerNudge({ ...VALID, clientId: 'evil' })).toBeNull()
    expect(parseManagerNudge({ ...VALID, workspaceId: '../x' })).toBeNull()
  })
})

describe('when a reminder is due', () => {
  const nudge = { days: ['thursday' as const], time: '09:00', timeZone: 'Europe/Madrid' }

  it('reads the wall clock in the user zone', () => {
    expect(localNow(NOW, 'Europe/Madrid')).toEqual({ date: '2026-10-15', day: 'thursday', minutes: 9 * 60 + 30 })
  })

  it('is due on a chosen day once the local time has passed, once a day', () => {
    expect(isNudgeDue(nudge, NOW)).toBe(true)
    expect(isNudgeDue({ ...nudge, time: '10:00' }, NOW)).toBe(false)
    expect(isNudgeDue({ ...nudge, lastSentOn: '2026-10-15' }, NOW)).toBe(false)
    expect(isNudgeDue({ ...nudge, days: ['friday'] }, NOW)).toBe(false)
  })

  it('covers the days until the next run', () => {
    expect(runWindowDays(['monday', 'thursday'], 'thursday')).toBe(4)
    expect(runWindowDays(['monday', 'thursday'], 'monday')).toBe(3)
    expect(runWindowDays(['thursday'], 'thursday')).toBe(7)
  })

  it('counts local days with nothing on them', () => {
    const tomorrow = NOW + 86_400_000
    expect(emptyDayCount([NOW, tomorrow], NOW, 4, 'Europe/Madrid')).toBe(2)
    expect(emptyDayCount([], NOW, 7, 'Europe/Madrid')).toBe(7)
  })
})

describe('the reminder link', () => {
  it('round-trips through the open route parameters', () => {
    const n = parseManagerNudge(VALID)!
    const url = new URL(managerOpenUrl(n))
    expect(url.origin + url.pathname).toBe('https://antwork.io/api/manager/open')
    expect(parseOpenParams(url.searchParams)).toEqual({
      clientId: 'codex',
      days: ['monday', 'thursday'],
      budget: 12,
      locale: 'es',
      workspaceId: 'ws_1',
    })
  })

  it('refuses a tampered link', () => {
    expect(parseOpenParams(new URLSearchParams('c=evil&d=monday&b=12&l=en&w=ws'))).toBeNull()
  })

  it('opens a prefilled chat where the client has one', () => {
    const prompt = managerRunPrompt({ days: ['monday', 'thursday'], budget: 12 }, 'en')
    expect(prompt).toMatch(/^Run my Antwork manager once, now/)
    expect(prompt).toMatch(/runs 2 times a week\. Create 6 drafts/)
    expect(aiChatUrl('chatgpt', prompt)).toMatch(/^https:\/\/chatgpt\.com\/\?q=/)
    expect(aiChatUrl('codex', prompt)).toBeNull()
  })
})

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
})
