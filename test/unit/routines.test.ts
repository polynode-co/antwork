/**
 * Routines (`src/lib/routines/`): plans the user's own AI runs on its
 * schedule. The cadence math, and the engine held to its rules: the
 * workspace's accounts, the Free plan's one routine, a run opened once and
 * joined after, the mode deciding what a run may do, its post limit, and a
 * due time with no run recorded as missed, once.
 */

type Doc = Record<string, unknown>
const store = new Map<string, Map<string, Doc>>()
const coll = (name: string) => {
  if (!store.has(name)) store.set(name, new Map())
  return store.get(name)!
}
let autoId = 0

class FakeTs {
  constructor(public ms: number) {}
  toMillis() {
    return this.ms
  }
  toDate() {
    return new Date(this.ms)
  }
}

function docRef(name: string, id: string) {
  return {
    id,
    async get() {
      const data = coll(name).get(id)
      return { id, exists: !!data, data: () => (data ? { ...data } : undefined), get: (k: string) => data?.[k] }
    },
    async set(d: Doc) {
      coll(name).set(id, { ...d })
    },
    async update(patch: Doc) {
      coll(name).set(id, { ...(coll(name).get(id) ?? {}), ...patch })
    },
    async delete() {
      coll(name).delete(id)
    },
  }
}

function query(name: string, filters: Array<[string, unknown]>) {
  const q = {
    where(field: string, op: string, value: unknown) {
      return op === '==' ? query(name, [...filters, [field, value]]) : q
    },
    orderBy() {
      return q
    },
    limit() {
      return q
    },
    async get() {
      const docs = [...coll(name).entries()]
        .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
        .map(([id, d]) => ({ id, data: () => ({ ...d }), ref: docRef(name, id) }))
      return { size: docs.length, docs }
    },
  }
  return q
}

const db = {
  collection: (name: string) => ({
    doc: (id?: string) => docRef(name, id ?? `auto${++autoId}`),
    where: (f: string, op: string, v: unknown) => query(name, []).where(f, op, v),
  }),
  async getAll(...refs: Array<ReturnType<typeof docRef>>) {
    return Promise.all(refs.map((r) => r.get()))
  },
  async runTransaction<T>(fn: (tx: unknown) => Promise<T>) {
    return fn({
      get: (ref: ReturnType<typeof docRef>) => ref.get(),
      update: (ref: ReturnType<typeof docRef>, patch: Doc) => void ref.update(patch),
    })
  },
  batch() {
    const ops: Array<() => Promise<void>> = []
    return {
      update: (ref: ReturnType<typeof docRef>, patch: Doc) => void ops.push(() => ref.update(patch)),
      commit: async () => {
        for (const op of ops) await op()
      },
    }
  },
}

const captured: Array<{ event: string; props: Doc }> = []
let routineLimit: number | null = 1

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: () => new FakeTs(Date.now()),
    fromMillis: (ms: number) => new FakeTs(ms),
    fromDate: (d: Date) => new FakeTs(d.getTime()),
  },
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
/** Workspaces the actor belongs to besides `ws1`. */
const alsoMemberOf = new Set<string>()
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: async (_u: string, ws: string) => ws === 'ws1' || alsoMemberOf.has(ws),
  canInWorkspace: async (_u: string, ws: string) => ws === 'ws1',
  workspaceBillingOwner: async () => 'owner1',
}))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerRoutineLimit: async () => routineLimit }))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Doc) => void captured.push({ event, props }),
}))

import { dueInstants, lastDueAtOrBefore, nextDueAfter, validateRoutineFields } from '@/lib/routines/cadence'
import {
  createRoutine,
  enforceRoutineLimit,
  pickOverLimit,
  markMissedRoutineRuns,
  openRoutineRun,
  ranFor,
  recordRoutinePosts,
  routineGate,
  updateRoutine,
  RUN_GRACE_MS,
  type RoutineDoc,
} from '@/lib/routines/routines'

const MADRID = 'Europe/Madrid'
const input = (over: Doc = {}) => ({
  name: 'Weekly updates',
  brief: '3 X posts on what shipped',
  accountIds: ['acc1'],
  cadence: { kind: 'weekly', days: [1, 4], time: '09:00', timezone: MADRID },
  mode: 'draft',
  maxPostsPerRun: 3,
  ...over,
})

beforeEach(() => {
  store.clear()
  captured.length = 0
  routineLimit = 1
  alsoMemberOf.clear()
  coll('social_accounts').set('acc1', { workspaceId: 'ws1', platform: 'x' })
  coll('social_accounts').set('acc2', { workspaceId: 'ws1', platform: 'linkedin' })
  coll('social_accounts').set('other', { workspaceId: 'ws2', platform: 'x' })
})

describe('cadence', () => {
  it('weekly: local 09:00 on the chosen ISO weekdays, through a DST change', () => {
    // Mon 2026-10-19 .. Mon 2026-11-02; Madrid leaves summer time on 2026-10-25.
    const from = Date.UTC(2026, 9, 18)
    const until = Date.UTC(2026, 10, 3)
    const due = dueInstants({ kind: 'weekly', days: [1, 4], time: '09:00', timezone: MADRID }, 0, from, until)
    expect(due.map((ms) => new Date(ms).toISOString())).toEqual([
      '2026-10-19T07:00:00.000Z',
      '2026-10-22T07:00:00.000Z',
      '2026-10-26T08:00:00.000Z',
      '2026-10-29T08:00:00.000Z',
      '2026-11-02T08:00:00.000Z',
    ])
  })

  it('interval: every N days from the local date it was created', () => {
    const anchor = Date.UTC(2026, 10, 1, 15) // Nov 1, 16:00 Madrid
    const c = { kind: 'interval' as const, everyDays: 3, time: '08:30', timezone: MADRID }
    const due = dueInstants(c, anchor, anchor, anchor + 10 * 86_400_000).map((ms) => new Date(ms).toISOString())
    // Nov 1 08:30 is before the anchor, so the first is Nov 4.
    expect(due).toEqual(['2026-11-04T07:30:00.000Z', '2026-11-07T07:30:00.000Z', '2026-11-10T07:30:00.000Z'])
    expect(nextDueAfter(c, anchor, Date.UTC(2026, 10, 5))).toBe(Date.UTC(2026, 10, 7, 7, 30))
    expect(lastDueAtOrBefore(c, anchor, Date.UTC(2026, 10, 5))).toBe(Date.UTC(2026, 10, 4, 7, 30))
  })

  it('refuses a routine without what it needs, naming the field', () => {
    expect(validateRoutineFields(input({ cadence: { kind: 'weekly', days: [], time: '09:00', timezone: MADRID } }))).toMatchObject({
      ok: false,
      param: 'cadence.days',
    })
    expect(validateRoutineFields(input({ cadence: { kind: 'weekly', days: [1], time: '9am', timezone: MADRID } }))).toMatchObject({
      param: 'cadence.time',
    })
    expect(validateRoutineFields(input({ mode: 'whenever' }))).toMatchObject({ param: 'mode' })
    // #2639: a new routine without a mode is a drafts routine; an edit leaves it alone.
    const noMode = input({})
    delete (noMode as Record<string, unknown>).mode
    expect(validateRoutineFields(noMode)).toMatchObject({ ok: true, fields: { mode: 'draft' } })
    expect(validateRoutineFields({ name: 'X' }, true)).toEqual({ ok: true, fields: { name: 'X' } })
    expect(validateRoutineFields(input({ maxPostsPerRun: 0 }))).toMatchObject({ param: 'maxPostsPerRun' })
    expect(validateRoutineFields({ status: 'paused' }, true)).toEqual({ ok: true, fields: {} })
  })
})

describe('managing routines', () => {
  it("refuses an account that is not the workspace's", async () => {
    const out = await createRoutine('u1', 'ws1', input({ accountIds: ['acc1', 'other'] }))
    expect(out).toMatchObject({ ok: false, code: 'routine_account_not_in_workspace' })
  })

  it('Free keeps one routine; a paid plan keeps more', async () => {
    expect(await createRoutine('u1', 'ws1', input())).toMatchObject({ ok: true })
    const second = await createRoutine('u1', 'ws1', input({ name: 'Second' }))
    expect(second).toMatchObject({ ok: false, code: 'routine_limit_reached' })
    expect((second as { upgradeUrl?: string }).upgradeUrl).toContain('/workspace/ws1/settings?section=billing&plan=pro&reason=routines&ref=routines')
    routineLimit = null
    expect(await createRoutine('u1', 'ws1', input({ name: 'Second' }))).toMatchObject({ ok: true })
    expect(captured.filter((c) => c.event === 'routine_created')).toHaveLength(2)
  })

  it('a non-member is told the workspace does not exist', async () => {
    expect(await createRoutine('u1', 'ws2', input())).toMatchObject({ ok: false, code: 'workspace_not_found' })
  })
})

async function makeRoutine(over: Doc = {}) {
  routineLimit = null
  const out = await createRoutine('u1', 'ws1', input(over))
  if (!out.ok) throw new Error(out.message)
  return out.routine.id
}

describe('a run', () => {
  it('opens once, then joins: a second get_post_context within the window is the same run', async () => {
    const id = await makeRoutine()
    const first = await openRoutineRun({ routineId: id, workspaceId: 'ws1', actorId: 'u1', client: 'claude_web' })
    const second = await openRoutineRun({ routineId: id, workspaceId: 'ws1', actorId: 'u1', client: 'claude_web' })
    if (!first.ok || !second.ok) throw new Error('refused')
    expect(second.context.run.id).toBe(first.context.run.id)
    expect(first.context.run.remaining).toBe(3)
    expect(first.context.instructions).toContain('Leave them as drafts')
    const runs = (coll('routines').get(id) as unknown as RoutineDoc).runs
    expect(runs).toHaveLength(1)
    expect(captured.filter((c) => c.event === 'routine_run_recorded' && c.props.phase === 'started')).toHaveLength(1)
  })

  it("names the workspace when the routine is in another of the actor's workspaces, and nobody else's", async () => {
    const id = await makeRoutine()
    coll('routines').set(id, { ...coll('routines').get(id), workspaceId: 'ws2' })
    coll('workspaces').set('ws2', { name: 'Side project' })
    // Not a member of ws2: the routine does not exist as far as this actor can tell.
    const stranger = await openRoutineRun({ routineId: id, workspaceId: 'ws1', actorId: 'u1' })
    expect(stranger).toMatchObject({ ok: false, code: 'routine_not_found' })
    expect((stranger as { message: string }).message).not.toContain('Side project')
    alsoMemberOf.add('ws2')
    const member = await openRoutineRun({ routineId: id, workspaceId: 'ws1', actorId: 'u1' })
    expect(member).toMatchObject({ ok: false, code: 'routine_not_found' })
    expect((member as { message: string }).message).toContain('is in the workspace "Side project"')
    expect((member as { message: string }).message).toContain('workspace_id="ws2"')
  })

  it('a paused routine does nothing', async () => {
    const id = await makeRoutine()
    await updateRoutine('u1', 'ws1', id, { status: 'paused' })
    expect(await openRoutineRun({ routineId: id, workspaceId: 'ws1', actorId: 'u1' })).toMatchObject({ code: 'routine_paused' })
    expect(await routineGate({ routineId: id, workspaceId: 'ws1', action: 'draft', accountIds: ['acc1'] })).toMatchObject({
      code: 'routine_paused',
    })
  })

  it('the mode decides what a run may do', async () => {
    const drafts = await makeRoutine({ mode: 'draft' })
    expect(await routineGate({ routineId: drafts, workspaceId: 'ws1', action: 'schedule', accountIds: ['acc1'] })).toMatchObject({
      code: 'routine_drafts_only',
    })
    const schedules = await makeRoutine({ mode: 'schedule' })
    expect(await routineGate({ routineId: schedules, workspaceId: 'ws1', action: 'schedule', accountIds: ['acc1'] })).toMatchObject({ ok: true })
    expect(await routineGate({ routineId: schedules, workspaceId: 'ws1', action: 'publish', accountIds: ['acc1'] })).toMatchObject({
      code: 'routine_no_publish',
    })
    const publishes = await makeRoutine({ mode: 'publish' })
    expect(await routineGate({ routineId: publishes, workspaceId: 'ws1', action: 'publish', accountIds: ['acc1'] })).toMatchObject({ ok: true })
  })

  it("holds a run to the routine's accounts and its post limit, and records what it made", async () => {
    const id = await makeRoutine({ maxPostsPerRun: 2 })
    expect(await routineGate({ routineId: id, workspaceId: 'ws1', action: 'draft', accountIds: ['acc2'] })).toMatchObject({
      code: 'routine_account_outside',
    })
    expect(await routineGate({ routineId: id, workspaceId: 'ws1', action: 'draft', accountIds: ['acc1', 'acc1'], newPosts: 2 })).toMatchObject({ ok: true })
    coll('posts').set('p1', { workspaceId: 'ws1' })
    coll('posts').set('p2', { workspaceId: 'ws1' })
    await recordRoutinePosts({ routineId: id, kind: 'drafted', postIds: ['p1', 'p2'], client: 'chatgpt' })
    expect(coll('posts').get('p1')).toMatchObject({ routineId: id })
    expect(await routineGate({ routineId: id, workspaceId: 'ws1', action: 'draft', accountIds: ['acc1'] })).toMatchObject({
      code: 'routine_run_full',
    })
    const run = (coll('routines').get(id) as unknown as RoutineDoc).runs[0]
    expect(run).toMatchObject({ postIds: ['p1', 'p2'], client: 'chatgpt', outcome: 'ran' })
  })

  it('another workspace cannot reach the routine', async () => {
    const id = await makeRoutine()
    expect(await routineGate({ routineId: id, workspaceId: 'ws2', action: 'draft', accountIds: ['acc1'] })).toMatchObject({
      code: 'routine_not_found',
    })
  })
})

describe('missed runs', () => {
  it('records a due time with no run as missed, once, and not one that ran', async () => {
    const id = await makeRoutine()
    // Created long before: the latest Monday/Thursday 09:00 is settled now.
    const created = Date.UTC(2026, 9, 1)
    coll('routines').set(id, { ...coll('routines').get(id)!, createdAt: new FakeTs(created) })
    const now = Date.UTC(2026, 10, 5, 18) // Thu Nov 5, 19:00 Madrid: 09:00 + grace has passed
    const first = await markMissedRoutineRuns(now)
    expect(first).toMatchObject({ checked: 1, missed: 1 })
    const runs = (coll('routines').get(id) as unknown as RoutineDoc).runs
    expect(runs.at(-1)).toMatchObject({ outcome: 'missed', dueAt: Date.UTC(2026, 10, 5, 8) })
    expect(await markMissedRoutineRuns(now)).toMatchObject({ checked: 1, missed: 0 })
    expect(captured.filter((c) => c.event === 'routine_run_missed')).toHaveLength(1)
  })

  it('a run started near its due time counts for it', () => {
    const due = Date.UTC(2026, 10, 5, 8)
    const run = { id: 'r', dueAt: null, startedAt: due + RUN_GRACE_MS - 1, client: null, postIds: [], scheduled: 0, published: 0, outcome: 'ran' as const }
    expect(ranFor([run], due)).toBe(true)
    expect(ranFor([{ ...run, startedAt: due + RUN_GRACE_MS + 60_000 }], due)).toBe(false)
  })
})

describe('downgrade to Free', () => {
  it('keeps the oldest routines and pauses the rest', () => {
    expect(pickOverLimit([{ id: 'c', createdAt: 3 }, { id: 'a', createdAt: 1 }, { id: 'b', createdAt: 2 }], 1)).toEqual(['b', 'c'])
    expect(pickOverLimit([{ id: 'a', createdAt: 1 }], 1)).toEqual([])
  })

  it('pauses routines past the plan with reason plan, and resuming one checks the limit again', async () => {
    routineLimit = null
    const first = (await createRoutine('u1', 'ws1', input({ name: 'First' }))) as { routine: { id: string } }
    const second = (await createRoutine('u1', 'ws1', input({ name: 'Second' }))) as { routine: { id: string } }
    routineLimit = 1
    expect(await enforceRoutineLimit('owner1')).toEqual([second.routine.id])
    expect(coll('routines').get(second.routine.id)).toMatchObject({ status: 'paused', statusReason: 'plan' })
    expect(coll('routines').get(first.routine.id)).toMatchObject({ status: 'active' })
    const resumed = await updateRoutine('u1', 'ws1', second.routine.id, { status: 'active' })
    expect(resumed).toMatchObject({ ok: false, code: 'routine_limit_reached' })
    await updateRoutine('u1', 'ws1', first.routine.id, { status: 'paused' })
    const swapped = await updateRoutine('u1', 'ws1', second.routine.id, { status: 'active' })
    expect(swapped).toMatchObject({ ok: true, routine: { status: 'active', statusReason: null } })
  })

  it('a run on a routine past the plan is refused and pauses it', async () => {
    routineLimit = null
    await createRoutine('u1', 'ws1', input({ name: 'First' }))
    const second = (await createRoutine('u1', 'ws1', input({ name: 'Second' }))) as { routine: { id: string } }
    routineLimit = 1
    const out = await openRoutineRun({ routineId: second.routine.id, workspaceId: 'ws1', actorId: 'u1' })
    expect(out).toMatchObject({ ok: false, code: 'routine_paused' })
    expect(coll('routines').get(second.routine.id)).toMatchObject({ statusReason: 'plan' })
  })
})

