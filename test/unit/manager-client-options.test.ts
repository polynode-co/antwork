/**
 * The manager setup offers every connected AI app, most recent first, and
 * offers Claude Code next to Claude when a "Claude" connection never said
 * which app it is (claude.ai, Desktop and Claude Code all register as "Claude").
 */

import { managerClientOptions } from '@/lib/manager/manager-clients'

const c = (clientName: string, surface: string | null, lastActiveAt: string) => ({ clientName, surface, lastActiveAt, createdAt: null })

describe('managerClientOptions', () => {
  it('lists each connected app once, most recently used first', () => {
    const ids = managerClientOptions([
      c('ChatGPT', 'chatgpt', '2026-10-10T00:00:00Z'),
      c('Claude', 'claude_code', '2026-10-15T00:00:00Z'),
      c('Claude', 'claude_web', '2026-10-12T00:00:00Z'),
      c('Claude', 'claude_code', '2026-10-01T00:00:00Z'),
    ]).map((o) => o.id)
    expect(ids).toEqual(['claude-code', 'claude-desktop', 'chatgpt'])
  })

  it('offers Claude Code next to Claude when the Claude app is unknown', () => {
    const ids = managerClientOptions([c('Claude', null, '2026-10-15T00:00:00Z')]).map((o) => o.id)
    expect(ids).toEqual(['claude-desktop', 'claude-code'])
  })

  it('offers one option when the app is known', () => {
    expect(managerClientOptions([c('Claude', 'claude_web', '2026-10-15T00:00:00Z')]).map((o) => o.id)).toEqual(['claude-desktop'])
  })

  it('is empty with nothing connected', () => {
    expect(managerClientOptions([])).toEqual([])
  })
})
