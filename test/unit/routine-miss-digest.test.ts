/**
 * The missed-routines email as a daily digest (`src/lib/routines/miss-digest.ts`):
 * which misses it lists, grouped per routine; that one person gets at most one
 * a day and a miss in between waits for the next; and the email's copy for one
 * routine and for several, in both languages.
 */

type Doc = Record<string, unknown>
const store = new Map<string, Map<string, Doc>>()
const coll = (name: string) => {
  if (!store.has(name)) store.set(name, new Map())
  return store.get(name)!
}
function docRef(name: string, id: string) {
  return {
    id,
    async get() {
      const data = coll(name).get(id)
      return { id, exists: !!data, data: () => (data ? { ...data } : undefined) }
    },
    async set(d: Doc) {
      coll(name).set(id, { ...d })
    },
    async update(patch: Doc) {
      coll(name).set(id, { ...(coll(name).get(id) ?? {}), ...patch })
    },
  }
}
const db = {
  collection: (name: string) => ({ doc: (id: string) => docRef(name, id) }),
  async runTransaction<T>(fn: (tx: unknown) => Promise<T>) {
    return fn({
      get: (ref: ReturnType<typeof docRef>) => ref.get(),
      update: (ref: ReturnType<typeof docRef>, patch: Doc) => void ref.update(patch),
    })
  },
}
const captured: Array<{ id: string; event: string; props: Doc }> = []

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (id: string, event: string, props: Doc) => void captured.push({ id, event, props }),
}))
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: async (error: unknown) => {
    throw error
  },
}))

import {
  MISS_DIGEST_COLLECTION,
  MISS_DIGEST_GAP_MS,
  MISS_LOOKBACK_MS,
  digestEntries,
  digestProps,
  missReason,
  pendingMisses,
  sendRoutineMissDigests,
} from '@/lib/routines/miss-digest'
import type { RoutineDoc, RoutineRun } from '@/lib/routines/routines'
import { routineMissed } from '@/lib/emails/lifecycle/routine-missed'
import { renderLiquid, visibleText } from '../utils/liquid'

const HOUR = 3600_000
const NOW = Date.UTC(2026, 11, 10, 12) // Thu Dec 10, 13:00 Madrid

const run = (over: Partial<RoutineRun>): RoutineRun => ({
  id: `run-${Math.random()}`,
  dueAt: NOW - 8 * HOUR,
  startedAt: null,
  client: null,
  postIds: [],
  scheduled: 0,
  published: 0,
  outcome: 'missed',
  ...over,
})

const routine = (over: Partial<RoutineDoc> = {}): RoutineDoc =>
  ({
    ownerId: 'u1',
    workspaceId: 'ws1',
    name: 'Weekly specials',
    cadence: { kind: 'daily', time: '08:00', timezone: 'Europe/Madrid' },
    runs: [],
    ...over,
  }) as RoutineDoc

beforeEach(() => {
  store.clear()
  captured.length = 0
})

describe('which misses a digest lists', () => {
  it('words each outcome with the reason its event carried', () => {
    expect(missReason(run({ outcome: 'no_callback' }))).toBe('no_callback')
    expect(missReason(run({ outcome: 'fire_failed', fireError: 'token_invalid' }))).toBe('token_invalid')
    expect(missReason(run({ outcome: 'fire_failed' }))).toBe('gave_up')
    expect(missReason(run({ outcome: 'missed' }))).toBeNull()
    expect(missReason(run({ outcome: 'missed', fireError: 'not_sent' }))).toBe('not_sent')
  })

  it('lists runs that did not happen, inside the lookback, not yet listed', () => {
    const runs = [
      run({ id: 'a' }),
      run({ id: 'ran', outcome: 'ran' }),
      run({ id: 'fired', outcome: 'fired' }),
      run({ id: 'listed', digestedAt: NOW - HOUR }),
      run({ id: 'old', dueAt: NOW - MISS_LOOKBACK_MS - HOUR }),
      run({ id: 'b', outcome: 'no_callback' }),
    ]
    expect(pendingMisses(runs, NOW).map((r) => r.id)).toEqual(['a', 'b'])
  })

  it('groups per routine, described by its latest miss, most recent routine first', () => {
    const entries = digestEntries(
      [
        {
          id: 'r1',
          doc: routine({ runs: [run({ dueAt: NOW - 30 * HOUR }), run({ dueAt: NOW - 6 * HOUR, outcome: 'fire_failed', fireError: 'token_invalid' })], trigger: { kind: 'claude_routine' } as never }),
        },
        { id: 'r2', doc: routine({ name: 'Monday recap', workspaceId: 'ws2', runs: [run({ dueAt: NOW - 3 * HOUR })] }) },
        { id: 'r3', doc: routine({ name: 'All good', runs: [run({ outcome: 'ran' })] }) },
      ],
      NOW
    )
    expect(entries.map((e) => [e.routine_id, e.missed_count, e.reason])).toEqual([
      ['r2', 1, 'never_started'],
      ['r1', 2, 'token_invalid'],
    ])
    expect(entries[1]).toMatchObject({ routine_name: 'Weekly specials', ai_name: 'Claude', due_label_en: 'Thursday 07:00', due_label_es: 'jueves 07:00' })
    expect(digestProps(entries)).toMatchObject({ routines_count: 2, workspace_id: 'ws2', routine_name: 'Monday recap' })
  })
})

describe('one digest per person per day', () => {
  const seed = (id: string, doc: RoutineDoc) => {
    coll('routines').set(id, doc as unknown as Doc)
    return { id, doc }
  }
  const stored = (id: string) => coll('routines').get(id) as unknown as RoutineDoc

  it('sends one per person with all their routines, and marks what it listed', async () => {
    const a = seed('r1', routine({ runs: [run({ id: 'm1' })] }))
    const b = seed('r2', routine({ name: 'Monday recap', runs: [run({ id: 'm2', outcome: 'no_callback' })] }))
    const c = seed('r3', routine({ ownerId: 'u2', runs: [run({ id: 'm3' })] }))

    expect(await sendRoutineMissDigests([a, b, c], NOW)).toBe(2)
    expect(captured.map((e) => [e.id, e.event, e.props.routines_count])).toEqual([
      ['u1', 'routine_missed_digest', 2],
      ['u2', 'routine_missed_digest', 1],
    ])
    expect(stored('r1').runs[0].digestedAt).toBe(NOW)
    expect(stored('r2').runs[0].digestedAt).toBe(NOW)
    expect(coll(MISS_DIGEST_COLLECTION).get('u1')).toMatchObject({ sentAt: NOW })
  })

  it('holds a miss that comes inside the day for the next digest, then lists only it', async () => {
    seed('r1', routine({ runs: [run({ id: 'm1' })] }))
    await sendRoutineMissDigests([{ id: 'r1', doc: stored('r1') }], NOW)

    // A new miss three hours later: no email yet.
    const later = NOW + 3 * HOUR
    coll('routines').set('r1', { ...stored('r1'), runs: [...stored('r1').runs, run({ id: 'm2', dueAt: later - HOUR })] } as unknown as Doc)
    expect(await sendRoutineMissDigests([{ id: 'r1', doc: stored('r1') }], later)).toBe(0)
    // Exactly 24 h on is still inside the mask's day; the next hourly tick sends.
    expect(await sendRoutineMissDigests([{ id: 'r1', doc: stored('r1') }], NOW + 24 * HOUR)).toBe(0)
    const next = NOW + 25 * HOUR
    expect(next - NOW).toBeGreaterThanOrEqual(MISS_DIGEST_GAP_MS)
    expect(await sendRoutineMissDigests([{ id: 'r1', doc: stored('r1') }], next)).toBe(1)
    expect((captured.at(-1)!.props.routines as Array<{ missed_count: number }>)[0].missed_count).toBe(1)
  })

  it('sends nothing to someone with no new misses', async () => {
    const a = seed('r1', routine({ runs: [run({ outcome: 'ran' }), run({ digestedAt: NOW - 30 * HOUR })] }))
    expect(await sendRoutineMissDigests([a], NOW)).toBe(0)
    expect(captured).toHaveLength(0)
  })
})

describe('the missed-routines email', () => {
  const entry = (name: string, due_en: string, due_es: string, reason: string, missed_count = 1) => ({
    routine_id: name,
    routine_name: name,
    workspace_id: 'ws1',
    ai_name: 'Claude',
    reason,
    due_label_en: due_en,
    due_label_es: due_es,
    missed_count,
    due_at: '',
  })
  const one = digestProps([entry('Weekly specials', 'Thursday 08:30', 'jueves 08:30', 'token_invalid')])
  const three = digestProps([
    entry('Weekly specials', 'Thursday 08:30', 'jueves 08:30', 'token_invalid'),
    entry('Monday recap', 'Monday 09:00', 'lunes 09:00', 'never_started', 3),
    entry('Launch teaser', 'Wednesday 18:00', 'miércoles 18:00', 'something_new'),
  ])
  const read = (props: Doc, locale: 'en' | 'es') => visibleText(renderLiquid(routineMissed.html, props, locale))
  const subject = (props: Doc, locale: 'en' | 'es') => renderLiquid(routineMissed.subject, props, locale)

  it('for one routine reads like a single notice, in English', () => {
    expect(subject(one, 'en')).toBe('Your autopilot routine “Weekly specials” didn’t run')
    const body = read(one, 'en')
    expect(body).toContain('your autopilot routine Weekly specials was due on Thursday 08:30, but it didn’t run.')
    expect(body).toContain('Weekly specials · was due Thursday 08:30')
    expect(body).toContain('The Claude routine’s API token was revoked or regenerated.')
    expect(body.match(/Open Autopilot/g)).toHaveLength(1)
  })

  it('for one routine, in Spanish', () => {
    expect(subject(one, 'es')).toBe('Tu rutina del piloto automático «Weekly specials» no se ejecutó')
    const body = read(one, 'es')
    expect(body).toContain('tu rutina del piloto automático Weekly specials tocaba el jueves 08:30, pero no se ejecutó.')
    expect(body).toContain('El token de API de la rutina de Claude se revocó o se regeneró.')
  })

  it('for three routines lists each, with its own reason and one button, in English', () => {
    expect(subject(three, 'en')).toBe('3 of your autopilot routines didn’t run')
    const body = read(three, 'en')
    expect(body).toContain('3 of your routines didn’t run')
    expect(body).toContain('Weekly specials · was due Thursday 08:30')
    expect(body).toContain('Monday recap · was due Monday 09:00 · 3 times')
    expect(body).toContain('Launch teaser · was due Wednesday 18:00')
    expect(body).toContain('The Claude routine’s API token was revoked or regenerated.')
    expect(body).toContain('Claude never started it.')
    expect(body).toContain('Antwork couldn’t reach Claude in time.')
    expect(body.match(/Open Autopilot/g)).toHaveLength(1)
  })

  it('for three routines, in Spanish', () => {
    expect(subject(three, 'es')).toBe('3 de tus rutinas del piloto automático no se ejecutaron')
    const body = read(three, 'es')
    expect(body).toContain('3 de tus rutinas no se ejecutaron')
    expect(body).toContain('Monday recap · tocaba el lunes 09:00 · 3 veces')
    expect(body).toContain('Claude no llegó a iniciarla.')
    expect(body).toContain('Antwork no pudo llegar a Claude a tiempo.')
    expect(body.match(/Abrir Piloto automático/g)).toHaveLength(1)
  })

  it('the plain text lists the same routines', () => {
    const text = renderLiquid(routineMissed.text, three, 'en')
    expect(text).toContain('Monday recap · was due Monday 09:00 · 3 times\nClaude never started it.')
    expect(renderLiquid(routineMissed.text, one, 'en')).toContain('The Claude routine’s API token was revoked')
  })

  it('keeps its utm tags', () => {
    for (const body of [routineMissed.html, routineMissed.text]) {
      expect(body).toContain('utm_campaign=autopilot-run-missed')
      expect(body).toContain('utm_content=open-autopilot')
    }
  })

  it('its workflow triggers on the digest, masked once per person per day', () => {
    expect(routineMissed.workflow?.trigger.filters.events.map((e) => e.id)).toEqual(['routine_missed_digest'])
    expect(routineMissed.workflow?.trigger_masking).toEqual({ hash: '{person.id}', ttl: 86_400, threshold: null })
    expect(MISS_DIGEST_GAP_MS).toBeGreaterThan(86_400_000)
  })
})
