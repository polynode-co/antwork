/**
 * Autopilot v3 (Pencil bDy07 list, mWGhu detail, D7o5JW form, wP8rO setup):
 * the totals and labels the pages compute from the runs the routines API
 * returns (`routine-summary.ts`), and every message key the pages read, in
 * both locales.
 */
import fs from 'fs'
import path from 'path'
import {
  chatPrompt,
  inTab,
  madeLabel,
  modeLine,
  needsYou,
  outcomeLabel,
  routineAi,
  runTotals,
  shortCadence,
  shortReason,
  upcomingRuns,
} from '@/components/routines/routine-summary'
import type { PublicRoutine, PublicRoutineRun } from '@/lib/routines/routines'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

type Msgs = Record<string, unknown>
const lookup = (msgs: Msgs, key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o as Msgs)?.[k], (msgs as Msgs).routines)

/** Enough of next-intl for these strings: `{x}` and `{count, plural, one {...} other {...}}`. */
function t(key: string, values: Record<string, string | number> = {}): string {
  const raw = lookup(en as Msgs, key)
  if (typeof raw !== 'string') throw new Error(`missing ${key}`)
  return raw
    .replace(/\{(\w+), plural, one \{([^}]*)\} other \{([^}]*)\}\}/g, (_, k, one, other) =>
      (Number(values[k]) === 1 ? one : other).replace('#', String(values[k])),
    )
    .replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? `{${k}}`))
}

const run = (over: Partial<PublicRoutineRun>): PublicRoutineRun => ({
  id: 'r',
  dueAt: '2026-11-09T09:00:00.000Z',
  startedAt: '2026-11-09T09:02:00.000Z',
  client: null,
  postIds: [],
  posts: 0,
  scheduled: 0,
  published: 0,
  outcome: 'ran',
  trigger: null,
  firedAt: null,
  fireError: null,
  sessionUrl: null,
  ...over,
})

const routine = (over: Partial<PublicRoutine> = {}): PublicRoutine => ({
  warning: null,
  object: 'routine',
  id: 'rt1',
  workspaceId: 'ws1',
  name: 'Weekly specials',
  brief: 'Specials',
  accountIds: ['a1', 'a2'],
  cadence: { kind: 'weekly', days: [1, 4], time: '10:00', timezone: 'Europe/Madrid' },
  mode: 'draft',
  maxPostsPerRun: 3,
  status: 'active',
  statusReason: null,
  trigger: { kind: 'own_scheduler' },
  createdAt: '2026-10-28T09:00:00.000Z',
  lastRunAt: null,
  nextDueAt: null,
  lastRun: null,
  missedRuns: 0,
  runs: [],
  ...over,
})

describe('runTotals', () => {
  it('sums what the kept runs made and counts the ones that ran', () => {
    const totals = runTotals([
      run({ posts: 3, scheduled: 0, published: 0 }),
      run({ outcome: 'fire_failed', fireError: 'token_invalid' }),
      run({ posts: 2, scheduled: 2, published: 1 }),
      run({ outcome: 'fired' }),
    ])
    expect(totals).toEqual({ window: 4, ran: 3, posts: 5, scheduled: 2, published: 1 })
  })

  it('is all zeros before the first run', () => {
    expect(runTotals([])).toEqual({ window: 0, ran: 0, posts: 0, scheduled: 0, published: 0 })
  })
})

describe('tabs', () => {
  const ok = routine({ runs: [run({ posts: 1 })] })
  const broken = routine({ runs: [run({ outcome: 'fire_failed', fireError: 'token_invalid' })] })
  const paused = routine({ status: 'paused', runs: [run({ outcome: 'missed' })] })
  const plan = routine({ status: 'paused', statusReason: 'plan' })

  it('"Needs you" holds an active routine whose last run did not happen, and one paused for the plan', () => {
    expect(needsYou(ok)).toBe(false)
    expect(needsYou(broken)).toBe(true)
    // A paused routine's old miss is not news.
    expect(needsYou(paused)).toBe(false)
    expect(needsYou(plan)).toBe(true)
  })

  it('splits on and paused', () => {
    expect([ok, broken, paused, plan].filter((r) => inTab(r, 'on'))).toHaveLength(2)
    expect([ok, broken, paused, plan].filter((r) => inTab(r, 'paused'))).toHaveLength(2)
    expect([ok, broken, paused, plan].filter((r) => inTab(r, 'all'))).toHaveLength(4)
  })
})

describe('labels', () => {
  it('reads a cadence short', () => {
    expect(shortCadence({ kind: 'weekly', days: [4, 1], time: '10:00', timezone: 'UTC' }, 'en', t)).toBe('Mon, Thu at 10:00')
    expect(shortCadence({ kind: 'weekly', days: [1, 2, 3, 4, 5], time: '12:00', timezone: 'UTC' }, 'en', t)).toBe('Weekdays at 12:00')
    expect(shortCadence({ kind: 'interval', everyDays: 3, time: '18:00', timezone: 'UTC' }, 'en', t)).toBe('Every 3 days at 18:00')
  })

  it('says what each run may do and how many posts', () => {
    expect(modeLine({ mode: 'draft', maxPostsPerRun: 3 }, t)).toBe('Drafts for my approval · up to 3 posts')
    expect(modeLine({ mode: 'schedule', maxPostsPerRun: 1 }, t)).toBe('Schedules · 1 post')
  })

  it('names what a run made by its furthest step', () => {
    expect(madeLabel(run({ posts: 3 }), t)).toBe('3 drafts')
    expect(madeLabel(run({ posts: 1, scheduled: 1 }), t)).toBe('1 scheduled')
    expect(madeLabel(run({ posts: 3, scheduled: 3, published: 3 }), t)).toBe('3 published')
    expect(madeLabel(run({}), t)).toBe('No posts')
  })

  it('words a run that did not happen in a few words', () => {
    expect(outcomeLabel(run({ outcome: 'fire_failed' }), t)).toBe("Couldn't start")
    expect(shortReason(run({ outcome: 'fire_failed', fireError: 'token_invalid' }), t)).toBe('token refused')
    expect(shortReason(run({ outcome: 'missed' }), t)).toBe('never started')
    expect(shortReason(run({ outcome: 'fire_failed', fireError: 'something_new' }), t)).toBe('failed')
  })

  it('names the AI and whether Antwork starts it', () => {
    expect(routineAi(routine({ trigger: { kind: 'claude_routine' } }), t)).toMatchObject({ name: 'Claude', antwork: true, logo: '/claude-logo.png' })
    expect(routineAi(routine({ runs: [run({ client: 'grok_bot' })] }), t)).toMatchObject({ name: 'Grok', antwork: false })
    expect(routineAi(routine(), t)).toMatchObject({ name: 'your AI', logo: null })
  })
})

describe('upcomingRuns', () => {
  it('lists the next three due times in order', () => {
    const now = Date.parse('2026-11-11T12:00:00.000Z') // a Wednesday
    const at = upcomingRuns({ kind: 'weekly', days: [1, 4], time: '10:00', timezone: 'Europe/Madrid' }, now, now)
    expect(at.map((x) => new Date(x).toISOString())).toEqual([
      '2026-11-12T09:00:00.000Z',
      '2026-11-16T09:00:00.000Z',
      '2026-11-19T09:00:00.000Z',
    ])
  })
})

describe('chatPrompt', () => {
  it('is what to tell an AI to save the same routine', () => {
    const text = chatPrompt(
      { name: 'Weekly specials', brief: 'This week’s specials.', mode: 'draft', maxPostsPerRun: 3, cadence: { kind: 'weekly', days: [1, 4], time: '10:00', timezone: 'UTC' }, accountIds: ['a1', 'a2'] },
      { locale: 'en', t, platformOf: (id) => (id === 'a1' ? 'instagram' : 'x') },
    )
    expect(text).toBe('Set up an Antwork routine called "Weekly specials": every Monday and Thursday at 10:00, draft up to 3 posts for Instagram and X, for my approval. Brief: This week’s specials.')
  })
})

describe('every key the Autopilot pages read exists in en and es', () => {
  const files = [
    'routines-page.tsx',
    'routine-detail-page.tsx',
    'routine-form-page.tsx',
    'routine-dialogs.tsx',
    'routine-suggestions-panel.tsx',
    'use-routines.ts',
    'routine-summary.ts',
  ].map((f) => fs.readFileSync(path.join(process.cwd(), 'src/components/routines', f), 'utf8'))

  // Literal keys: t('x.y'), t(`x.y`), tr('x.y').
  const literal = new Set<string>()
  for (const src of files) {
    for (const m of src.matchAll(/\bt[r]?\(\s*['`]([A-Za-z0-9_.]+)['`]/g)) literal.add(m[1])
  }

  // Keys built from a value, expanded against what the value can be.
  const modes = ['draft', 'schedule', 'publish']
  const reasons = ['token_invalid', 'routine_paused_or_bad_request', 'no_access', 'routine_not_found', 'no_subscriptions', 'no_endpoints', 'delivery_failed', 'expired', 'gave_up', 'not_sent', 'no_callback', 'missed', 'other']
  const dynamic = [
    ...['all', 'on', 'paused', 'needsYou'].map((k) => `list.tabs.${k}`),
    ...['ran', 'missed', 'pending'].map((k) => `list.legend.${k}`),
    ...modes.flatMap((m) => [`list.modeLabel.${m}`, `list.modeShort.${m}`, `editor.chatPrompt.${m}`, `modes.${m}`, `modeHints.${m}`]),
    ...reasons.map((r) => `list.shortReasons.${r}`),
    ...['plan', 'runs', 'control'].flatMap((k) => [`emptyState.steps.${k}.title`, `emptyState.steps.${k}.body`]),
    ...['draft', 'pending_approval', 'scheduled', 'published', 'failed'].map((s) => `detail.postStatus.${s}`),
    ...['claude', 'claudecode', 'chatgpt', 'grok', 'codex', 'other'].map((k) => `setup.tabs.${k}`),
    ...['claude', 'claudecode', 'chatgpt', 'grok', 'codex', 'other'].map((k) => `setup.where.${k}`),
    ...['default', 'chatgpt', 'grok', 'codex'].map((k) => `setup.connector.${k}`),
    ...['claude_routine', 'chatgpt_events', 'webhook'].map((k) => `triggerSetup.${k}`),
    ...['firing', 'fired', 'fire_failed', 'no_callback'].map((k) => `runsExtra.${k}`),
    'form.weekly',
    'form.interval',
  ]

  it('found the literal keys', () => {
    expect(literal.size).toBeGreaterThan(80)
  })

  it.each([...literal, ...dynamic])('%s', (key) => {
    expect(typeof lookup(en as Msgs, key)).toBe('string')
    expect(typeof lookup(es as Msgs, key)).toBe('string')
  })
})
