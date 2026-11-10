/**
 * "Suggested for you" on the Autopilot page: ready-made routines from the
 * user's connected AIs and this workspace's accounts (Iker, 2026-11-10:
 * "routines should suggest preconfigured setup based on the users connected AIs").
 */
import {
  MAX_SUGGESTIONS,
  connectedAis,
  suggestRoutines,
  textAccounts,
  triggerFor,
} from '@/components/routines/routine-suggestions'

const nameOf = (key: string) => `name:${key}`

describe('connectedAis', () => {
  it('names each app once, most recent first, with the trigger that fits it', () => {
    const ais = connectedAis([
      { clientName: 'Claude', surface: 'claude_code' },
      { clientName: 'ChatGPT', surface: 'chatgpt' },
      { clientName: 'Claude', surface: 'claude_code' },
      { clientName: 'Codex', surface: 'codex' },
    ])
    expect(ais.map((a) => [a.id, a.trigger])).toEqual([
      ['claude-code', 'claude_routine'],
      ['chatgpt', 'chatgpt_events'],
      ['codex', 'own_scheduler'],
    ])
  })

  it('tells Claude Code and claude.ai apart by surface, not by the shared name', () => {
    expect(connectedAis([{ clientName: 'Claude', surface: 'claude_web' }])[0]?.id).toBe('claude-desktop')
  })

  it('leaves out automation tools and clients it cannot name', () => {
    expect(connectedAis([{ clientName: 'n8n', surface: 'n8n' }, { clientName: 'Something Unknown' }])).toEqual([])
  })

  it('starts Claude and ChatGPT from Antwork, everything else from its own schedule', () => {
    expect(triggerFor('claude-desktop')).toBe('claude_routine')
    expect(triggerFor('grok-bot')).toBe('own_scheduler')
    expect(triggerFor('cursor')).toBe('own_scheduler')
  })
})

describe('suggestRoutines', () => {
  const accounts = [
    { id: 'li', platform: 'linkedin' },
    { id: 'x1', platform: 'x' },
    { id: 'ig', platform: 'instagram' },
    { id: 'yt', platform: 'youtube' },
  ]

  it('uses only accounts a run can post to without a file', () => {
    expect(textAccounts(accounts).map((a) => a.id)).toEqual(['li', 'x1'])
    for (const s of suggestRoutines({ accounts, nameOf, existingNames: [] })) {
      expect(s.accountIds).not.toContain('ig')
      expect(s.accountIds).not.toContain('yt')
    }
  })

  it('suggests a LinkedIn rhythm and daily X only when those accounts exist', () => {
    const keys = suggestRoutines({ accounts, nameOf, existingNames: [] }).map((s) => s.key)
    expect(keys).toEqual(['weeklyRecap', 'linkedinRhythm', 'xWeekdays', 'bestPostAgain'])
    const onlyThreads = suggestRoutines({ accounts: [{ id: 't', platform: 'threads' }], nameOf, existingNames: [] }).map((s) => s.key)
    expect(onlyThreads).toEqual(['weeklyRecap', 'bestPostAgain', 'monthlyNews'])
  })

  it('suggests nothing for a workspace with only photo and video networks', () => {
    expect(suggestRoutines({ accounts: [{ id: 'ig', platform: 'instagram' }], nameOf, existingNames: [] })).toEqual([])
  })

  it('leaves out what the user already has, by name, and shows at most four', () => {
    const keys = suggestRoutines({ accounts, nameOf, existingNames: ['NAME:weeklyRecap '] }).map((s) => s.key)
    expect(keys).not.toContain('weeklyRecap')
    expect(keys.length).toBeLessThanOrEqual(MAX_SUGGESTIONS)
  })

  it('starts every suggestion as drafts the user approves', () => {
    for (const s of suggestRoutines({ accounts, nameOf, existingNames: [] })) {
      expect(s.draft.mode).toBe('draft')
      expect(s.draft.maxPostsPerRun).toBeGreaterThanOrEqual(1)
      expect(s.draft.maxPostsPerRun).toBeLessThanOrEqual(5)
    }
  })
})
