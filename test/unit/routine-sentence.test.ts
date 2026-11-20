/**
 * The Routines list's words (`src/components/routines/routine-sentence.ts`):
 * a routine read as one sentence, its last runs as dots, the reason a run went
 * wrong, and the next run.
 */
import {
  aiName,
  cadencePhrase,
  nextRunLabel,
  problemRun,
  problemText,
  routineSentence,
  runDots,
  runsInLabel,
} from '@/components/routines/routine-sentence'
import type { PublicRoutine, PublicRoutineRun } from '@/lib/routines/routines'
import en from '@/messages/en.json'

type Msgs = Record<string, unknown>
/** Enough of next-intl for these strings: `{x}` and `{count, plural, one {...} other {...}}`. */
function t(key: string, values: Record<string, string | number> = {}): string {
  const raw = key.split('.').reduce<unknown>((o, k) => (o as Msgs)?.[k], (en as Msgs).routines) as string
  if (typeof raw !== 'string') throw new Error(`missing ${key}`)
  return raw
    .replace(/\{(\w+), plural, one \{([^}]*)\} other \{([^}]*)\}\}/g, (_, k, one, other) =>
      (Number(values[k]) === 1 ? one : other).replace('#', String(values[k])),
    )
    .replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? `{${k}}`))
}

const run = (over: Partial<PublicRoutineRun>): PublicRoutineRun => ({
  id: 'r',
  dueAt: null,
  startedAt: null,
  client: null,
  postIds: [],
  posts: 0,
  scheduled: 0,
  published: 0,
  outcome: 'ran',
  trigger: 'own_scheduler',
  firedAt: null,
  fireError: null,
  sessionUrl: null,
  ...over,
})

const routine = (over: Partial<PublicRoutine>): PublicRoutine => ({
  warning: null,
  object: 'routine',
  id: 'rt1',
  workspaceId: 'ws1',
  name: 'Weekly specials',
  brief: 'specials',
  accountIds: ['ig', 'fb'],
  cadence: { kind: 'weekly', days: [1], time: '09:00', timezone: 'Europe/Madrid' },
  mode: 'schedule',
  maxPostsPerRun: 2,
  status: 'active',
  statusReason: null,
  trigger: { kind: 'claude_routine', fireUrl: null, tokenLast4: null } as unknown as PublicRoutine['trigger'],
  createdAt: null,
  lastRunAt: null,
  nextDueAt: null,
  lastRun: null,
  missedRuns: 0,
  runs: [],
  ...over,
})

const platformOf = (id: string) => ({ ig: 'instagram', fb: 'facebook', li: 'linkedin' })[id]

describe('the routine as a sentence', () => {
  it('reads the cadence, the AI, the mode, the count and the platforms', () => {
    expect(routineSentence(routine({}), { locale: 'en', t, platformOf })).toBe(
      'Every Monday at 09:00, Claude schedules up to 2 posts on Instagram and Facebook.',
    )
    const drafts = routine({
      mode: 'draft',
      maxPostsPerRun: 1,
      accountIds: ['li'],
      cadence: { kind: 'weekly', days: [4, 2], time: '08:30', timezone: 'Europe/Madrid' },
      trigger: { kind: 'chatgpt_events' } as PublicRoutine['trigger'],
    })
    expect(routineSentence(drafts, { locale: 'en', t, platformOf })).toBe(
      'Every Tuesday and Thursday at 08:30, ChatGPT drafts 1 post for LinkedIn, for you to approve.',
    )
  })

  it('counts accounts the page cannot see instead of saying there are none', () => {
    expect(routineSentence(routine({ accountIds: ['gone'] }), { locale: 'en', t, platformOf })).toBe(
      'Every Monday at 09:00, Claude schedules up to 2 posts on 1 account.',
    )
  })

  it('every day and every few days', () => {
    expect(cadencePhrase({ kind: 'weekly', days: [1, 2, 3, 4, 5, 6, 7], time: '09:00', timezone: 'UTC' }, 'en', t)).toBe('Every day at 09:00')
    expect(cadencePhrase({ kind: 'weekly', days: [5, 1, 2, 3, 4], time: '12:00', timezone: 'UTC' }, 'en', t)).toBe('Every weekday at 12:00')
    expect(cadencePhrase({ kind: 'interval', everyDays: 3, time: '18:00', timezone: 'UTC' }, 'en', t)).toBe('Every 3 days at 18:00')
  })

  it("names the AI from the trigger, or from the last run's client for one the AI runs itself", () => {
    expect(aiName(routine({ trigger: { kind: 'own_scheduler' } as PublicRoutine['trigger'], runs: [run({ client: 'grok_bot' })] }), t)).toBe('Grok')
    expect(aiName(routine({ trigger: { kind: 'own_scheduler' } as PublicRoutine['trigger'], runs: [] }), t)).toBe('your AI')
    expect(runsInLabel(routine({}), t)).toEqual({ label: 'Started by Antwork', antwork: true })
    expect(runsInLabel(routine({ trigger: { kind: 'own_scheduler' } as PublicRoutine['trigger'], runs: [run({ client: 'chatgpt' })] }), t).label).toBe(
      "ChatGPT's own schedule",
    )
  })
})

describe('runs', () => {
  it('shows the last 8, oldest left, padded with empty dots', () => {
    const runs = [run({ outcome: 'missed' }), run({ outcome: 'fired' }), run({ outcome: 'no_callback' })]
    expect(runDots(runs)).toEqual(['none', 'none', 'none', 'none', 'none', 'missed', 'ran', 'missed'])
  })

  it('flags the latest run when it went wrong, on an active routine only, with a plain reason', () => {
    const thursday = Date.UTC(2026, 10, 5, 7, 30)
    const missed = run({ outcome: 'missed', dueAt: new Date(thursday).toISOString() })
    const r = routine({ trigger: { kind: 'own_scheduler' } as PublicRoutine['trigger'], runs: [missed, run({ client: 'chatgpt' })] })
    expect(problemRun(r)).toBe(missed)
    expect(problemText(missed, r, { locale: 'en', t })).toBe("Didn't run on Thursday: ChatGPT never started it.")
    expect(problemRun({ ...r, status: 'paused' })).toBeNull()
    const failed = run({ outcome: 'fire_failed', fireError: 'token_invalid', dueAt: new Date(thursday).toISOString() })
    expect(problemText(failed, routine({ runs: [failed] }), { locale: 'en', t })).toContain('Claude refused the token')
  })
})

describe('the next run', () => {
  it('reads today and tomorrow, otherwise the date', () => {
    const now = new Date(Date.UTC(2026, 10, 9, 8, 0))
    const opts = { locale: 'en', t, relative: true, now }
    expect(nextRunLabel(new Date(Date.UTC(2026, 10, 9, 16, 0)).toISOString(), 'Europe/Madrid', opts)).toBe('today at 17:00')
    expect(nextRunLabel(new Date(Date.UTC(2026, 10, 10, 8, 0)).toISOString(), 'Europe/Madrid', opts)).toBe('tomorrow at 09:00')
    expect(nextRunLabel(new Date(Date.UTC(2026, 10, 16, 8, 0)).toISOString(), 'Europe/Madrid', { locale: 'en', t })).toBe('Mon, Nov 16 · 09:00')
  })
})
