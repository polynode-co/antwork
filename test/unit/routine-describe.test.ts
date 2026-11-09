/**
 * A routine as `manage_routine` answers it (`src/lib/routines/describe.ts`):
 * the Autopilot page's sentence, and the setup an AI acts on.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))

import { describeRoutine, routineSetup } from '@/lib/routines/describe'
import type { PublicRoutine } from '@/lib/routines/routines'

const base = {
  object: 'routine',
  id: 'r1',
  workspaceId: 'ws1',
  name: 'Weekly specials',
  brief: 'Specials',
  accountIds: ['a1', 'a2'],
  cadence: { kind: 'weekly', days: [1], time: '09:00', timezone: 'Europe/Madrid' },
  mode: 'schedule',
  maxPostsPerRun: 2,
  status: 'active',
  statusReason: null,
  trigger: { kind: 'claude_routine' },
  createdAt: null,
  lastRunAt: null,
  nextDueAt: null,
  lastRun: null,
  missedRuns: 0,
  runs: [],
} as unknown as PublicRoutine

describe('describeRoutine', () => {
  it('reads like the Autopilot page and links to it', () => {
    const d = describeRoutine(base, new Map([['a1', 'instagram'], ['a2', 'facebook']]))
    expect(d.sentence).toBe('Every Monday at 09:00, Claude schedules up to 2 posts on Instagram and Facebook.')
    expect(d.autopilotUrl).toMatch(/\/workspace\/ws1\/routines$/)
    expect(d.setup.runsFrom).toBe('claude_routine')
    expect(d.setup.prompt).toMatch(/Follow the instructions in that message/) // Claude only acts on Antwork's fire text when its own prompt says to
  })

  it('an own-schedule routine carries its prompt and the steps for each AI', () => {
    const s = routineSetup({ ...base, trigger: { kind: 'own_scheduler' } } as PublicRoutine)
    expect(s.prompt).toContain('routine_id="r1"')
    expect(Object.keys(s.steps ?? {})).toEqual(['claude', 'chatgpt', 'grok', 'codex'])
  })

  it('a ChatGPT-events routine carries the subscription prompt', () => {
    const s = routineSetup({ ...base, trigger: { kind: 'chatgpt_events' } } as PublicRoutine)
    expect(s.prompt).toContain('routine.due')
  })
})
