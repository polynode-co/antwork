/**
 * Routines Antwork starts (`src/lib/routines/fire.ts`, `trigger.ts`,
 * `claude-fire.ts`, `mcp-events.ts`, `routine-webhook.ts`): the trigger kept
 * on the routine with the Claude token sealed, one Cloud Task per due time,
 * a due time claimed before anything goes out and never fired twice, Claude's
 * answers mapped to a run outcome, the AI's first call joining the started
 * run, stale starts settled by the hourly check, ChatGPT's MCP Events
 * subscription verified before it is kept, and the routine.due webhook.
 *
 * Every outbound HTTP call is mocked: nothing reaches Anthropic or OpenAI.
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
    async set(d: Doc, opts?: { merge?: boolean }) {
      coll(name).set(id, opts?.merge ? { ...(coll(name).get(id) ?? {}), ...d } : { ...d })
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
        .map(([id, d]) => ({ id, data: () => ({ ...d }), get: (k: string) => d[k], ref: docRef(name, id) }))
      return { size: docs.length, empty: docs.length === 0, docs }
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
const enqueued: Array<{ task: Doc; name: string; at: Date }> = []
const webhookQueued: Array<{ endpointIds: string[]; event: Doc }> = []
let hasWebhooks = true
const posts: Array<{ url: string; body: string; headers: Record<string, string> }> = []
let answer: (url: string, body: string) => { status: number; body: string } = () => ({ status: 200, body: '{}' })

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: () => new FakeTs(Date.now()),
    fromMillis: (ms: number) => new FakeTs(ms),
    fromDate: (d: Date) => new FakeTs(d.getTime()),
  },
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: async (u: string, ws: string) => ws === 'ws1' && u !== 'stranger',
  canInWorkspace: async (_u: string, ws: string) => ws === 'ws1',
  workspaceBillingOwner: async () => 'owner1',
}))
jest.mock('@/lib/billing/analytics-access', () => ({
  ownerRoutineLimit: async () => null,
  ownerHasWebhooks: async () => hasWebhooks,
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Doc) => void captured.push({ event, props }),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    enqueueRoutineFire: async (task: Doc, name: string, at: Date) => {
      enqueued.push({ task, name, at })
      return name
    },
  },
}))
jest.mock('@/lib/webhooks/emit', () => ({
  buildWebhookEvent: (type: string, workspaceId: string, data: Doc) => ({ id: 'evt_x', type, workspaceId, data }),
  enqueueWebhookEvent: async (endpointIds: string[], event: Doc) => {
    webhookQueued.push({ endpointIds, event })
    return endpointIds.length
  },
}))
jest.mock('@/lib/ssrf-safe-fetch', () => {
  class SsrfError extends Error {}
  return {
    SsrfError,
    ssrfSafePost: async (url: string, body: string, opts: { headers?: Record<string, string> } = {}) => {
      posts.push({ url, body, headers: opts.headers ?? {} })
      const a = answer(url, body)
      return { status: a.status, body: Buffer.from(a.body) }
    },
  }
})

process.env.MCP_CONNECT_SECRET = 'test-connect-secret'

import { createHmac } from 'node:crypto'
import { createRoutine, markMissedRoutineRuns, openRoutineRun, openRun, runRoutineNow, serializeRoutine, settleStaleFires, updateRoutine, type RoutineDoc, type RoutineRun } from '@/lib/routines/routines'
import { LISTEN_CHECK_AHEAD_MS, listenCheckDueAt } from '@/lib/routines/listen-check'
import { claimDecision, fireRoutineDue, fireTaskName, FIRE_GIVE_UP_MS } from '@/lib/routines/fire'
import { publicTrigger, validateTrigger } from '@/lib/routines/trigger'
import { claudeFireText } from '@/lib/routines/claude-fire'
import { openSecret } from '@/lib/webhooks/secret'
import {
  deliverRoutineDueEvents,
  listMcpEvents,
  subscribeMcpEvent,
  subscriptionId,
  unsubscribeMcpEvent,
  validEventSecret,
} from '@/lib/routines/mcp-events'

const FIRE_URL = 'https://api.anthropic.com/v1/claude_code/routines/trig_01ABCdef/fire'
const TOKEN = 'sk-ant-oat01-abcdefghijklmnopqrstuvwxyz0123'
const SECRET = `whsec_${Buffer.alloc(32, 7).toString('base64')}`
const MADRID = 'Europe/Madrid'
const base = (over: Doc = {}) => ({
  name: 'Weekly specials',
  brief: '2 posts about the special',
  accountIds: ['acc1'],
  cadence: { kind: 'weekly', days: [1, 4], time: '09:00', timezone: MADRID },
  mode: 'schedule',
  maxPostsPerRun: 2,
  ...over,
})

beforeEach(() => {
  store.clear()
  captured.length = 0
  enqueued.length = 0
  webhookQueued.length = 0
  posts.length = 0
  hasWebhooks = true
  answer = () => ({ status: 200, body: '{}' })
  coll('social_accounts').set('acc1', { workspaceId: 'ws1' })
})

async function claudeRoutine(): Promise<string> {
  const r = await createRoutine('user1', 'ws1', base({ trigger: { kind: 'claude_routine', fireUrl: FIRE_URL, token: TOKEN } }))
  if (!r.ok) throw new Error(JSON.stringify(r))
  return r.routine.id
}
const routine = (id: string) => coll('routines').get(id) as unknown as RoutineDoc

describe('the trigger on a routine', () => {
  it('keeps the Claude token sealed, shows only its last 4, and refuses any other URL', async () => {
    const id = await claudeRoutine()
    const stored = routine(id).trigger!
    expect(stored.tokenSealed).not.toContain(TOKEN)
    expect(openSecret('routine-trigger', stored.tokenSealed)).toBe(TOKEN)
    expect(publicTrigger(stored)).toEqual({ kind: 'claude_routine', fireUrl: FIRE_URL, tokenLast4: '0123' })
    expect(JSON.stringify((await createRoutine('user1', 'ws1', base())).ok && publicTrigger(undefined))).not.toContain('sk-ant')

    expect(validateTrigger({ kind: 'claude_routine', fireUrl: 'https://evil.example/v1/claude_code/routines/trig_1/fire', token: TOKEN }, null)).toMatchObject({ ok: false, param: 'trigger.fireUrl' })
    expect(validateTrigger({ kind: 'claude_routine', fireUrl: FIRE_URL, token: 'not-a-token' }, null)).toMatchObject({ ok: false, param: 'trigger.token' })
    expect(validateTrigger({ kind: 'nope' }, null)).toMatchObject({ ok: false, param: 'trigger.kind' })
  })

  it('keeps the saved token on an edit that leaves it out, but not for a new URL', async () => {
    const id = await claudeRoutine()
    const kept = validateTrigger({ kind: 'claude_routine', fireUrl: FIRE_URL }, routine(id).trigger)
    expect(kept).toMatchObject({ ok: true, trigger: { tokenLast4: '0123' } })
    const moved = validateTrigger({ kind: 'claude_routine', fireUrl: FIRE_URL.replace('trig_01ABCdef', 'trig_02XYZ') }, routine(id).trigger)
    expect(moved).toMatchObject({ ok: false, param: 'trigger.token' })
  })

  it('queues one task for the next due time, named so a repeat is a no-op, and a new generation on each change', async () => {
    const id = await claudeRoutine()
    expect(enqueued).toHaveLength(1)
    const due = enqueued[0].task.dueAt as number
    expect(enqueued[0].name).toBe(fireTaskName({ routineId: id, dueAt: due, gen: 0 }))
    expect(enqueued[0].at.getTime()).toBe(due)

    await updateRoutine('user1', 'ws1', id, { status: 'paused' })
    expect(routine(id).triggerGen).toBe(1)
    expect(enqueued).toHaveLength(1) // paused: nothing queued
    await updateRoutine('user1', 'ws1', id, { status: 'active' })
    expect(enqueued.at(-1)!.task.gen).toBe(2)
  })

  it('an own-scheduler routine queues nothing', async () => {
    await createRoutine('user1', 'ws1', base())
    expect(enqueued).toHaveLength(0)
  })

  it('a webhook trigger needs the webhooks entitlement', async () => {
    hasWebhooks = false
    expect(await createRoutine('user1', 'ws1', base({ trigger: { kind: 'webhook' } }))).toMatchObject({ ok: false, code: 'trigger_requires_upgrade' })
  })
})

describe('claiming a due time', () => {
  const doc = (runs: RoutineRun[] = [], over: Partial<RoutineDoc> = {}) =>
    ({ status: 'active', trigger: { kind: 'claude_routine' }, triggerGen: 3, runs, ...over }) as unknown as RoutineDoc
  const task = { routineId: 'r1', dueAt: 1_000_000, gen: 3 }
  const run = (over: Partial<RoutineRun>): RoutineRun => ({ id: 'x', dueAt: task.dueAt, startedAt: null, client: null, postIds: [], scheduled: 0, published: 0, outcome: 'firing', ...over })

  it('skips a stale generation, a paused routine, a deleted one, and a due time already fired', () => {
    expect(claimDecision(doc([], { triggerGen: 2 }), task, task.dueAt).skip).toBe('stale')
    expect(claimDecision(doc([], { status: 'paused' }), task, task.dueAt).skip).toBe('stale')
    expect(claimDecision(null, task, task.dueAt).skip).toBe('not_found')
    expect(claimDecision(doc([run({ outcome: 'fired' })]), task, task.dueAt).skip).toBe('already_fired')
    expect(claimDecision(doc([run({ outcome: 'ran' })]), task, task.dueAt).skip).toBe('already_fired')
  })

  it('waits while another attempt holds the lease, retries a firing run after it, gives up past two hours', () => {
    expect(claimDecision(doc([run({ firingUntil: task.dueAt + 60_000 })]), task, task.dueAt + 1000).decision).toBe('wait')
    expect(claimDecision(doc([run({ firingUntil: null })]), task, task.dueAt + 1000).decision).toBe('go')
    expect(claimDecision(doc(), task, task.dueAt + FIRE_GIVE_UP_MS + 1).decision).toBe('give_up')
  })
})

describe('firing a Claude routine', () => {
  it('starts it once, records the session, and never sends again for that due time', async () => {
    const id = await claudeRoutine()
    const due = enqueued[0].task.dueAt as number
    answer = () => ({ status: 200, body: JSON.stringify({ type: 'routine_fire', claude_code_session_id: 's1', claude_code_session_url: 'https://claude.ai/code/s1' }) })

    expect(await fireRoutineDue({ routineId: id, dueAt: due, gen: 0 }, due)).toMatchObject({ outcome: 'fired' })
    expect(posts).toHaveLength(1)
    expect(posts[0].url).toBe(FIRE_URL)
    expect(posts[0].headers.Authorization).toBe(`Bearer ${TOKEN}`)
    expect(posts[0].headers['anthropic-version']).toBe('2026-10-21')
    expect(JSON.parse(posts[0].body).text).toBe(claudeFireText({ id, name: 'Weekly specials', dueAt: due, timezone: routine(id).cadence.timezone }))
    expect(JSON.parse(posts[0].body).text).toContain(`scheduled for `)
    expect(routine(id).runs.at(-1)).toMatchObject({ dueAt: due, outcome: 'fired', sessionUrl: 'https://claude.ai/code/s1', trigger: 'claude_routine' })
    expect(enqueued.at(-1)!.task.dueAt).toBeGreaterThan(due) // the next one is queued

    // A retry of the same task (Cloud Tasks at-least-once) sends nothing.
    expect(await fireRoutineDue({ routineId: id, dueAt: due, gen: 0 }, due + 5000)).toEqual({ outcome: 'already_fired' })
    expect(posts).toHaveLength(1)
    expect(captured.filter((c) => c.event === 'routine_fired')).toHaveLength(1)
    expect(JSON.stringify(captured)).not.toContain(TOKEN)
  })

  it('a refused token fails the run for good with a reason the page words', async () => {
    const id = await claudeRoutine()
    const due = enqueued[0].task.dueAt as number
    answer = () => ({ status: 401, body: '{}' })
    expect(await fireRoutineDue({ routineId: id, dueAt: due, gen: 0 }, due)).toMatchObject({ outcome: 'fire_failed', reason: 'token_invalid' })
    expect(routine(id).runs.at(-1)).toMatchObject({ outcome: 'fire_failed', fireError: 'token_invalid' })
    expect(captured.find((c) => c.event === 'routine_fire_failed')!.props.reason).toBe('token_invalid')
  })

  it('a 503 or 429 is retried: the run stays firing with the lease released, then a later attempt starts it', async () => {
    const id = await claudeRoutine()
    const due = enqueued[0].task.dueAt as number
    answer = () => ({ status: 503, body: '' })
    expect(await fireRoutineDue({ routineId: id, dueAt: due, gen: 0 }, due)).toEqual({ outcome: 'retry', reason: 'unavailable' })
    expect(routine(id).runs.at(-1)).toMatchObject({ outcome: 'firing', firingUntil: null, fireError: 'unavailable' })
    answer = () => ({ status: 200, body: '{}' })
    expect(await fireRoutineDue({ routineId: id, dueAt: due, gen: 0 }, due + 30_000)).toMatchObject({ outcome: 'fired' })
    expect(routine(id).runs.filter((r) => r.dueAt === due)).toHaveLength(1)
  })

  it("the AI's first get_post_context joins the started run instead of opening another", async () => {
    const id = await claudeRoutine()
    const due = enqueued[0].task.dueAt as number
    await fireRoutineDue({ routineId: id, dueAt: due, gen: 0 }, due)
    const opened = await openRoutineRun({ routineId: id, workspaceId: 'ws1', actorId: 'user1', client: 'claude', now: due + 60_000 })
    expect(opened.ok).toBe(true)
    const runs = routine(id).runs
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ outcome: 'ran', startedAt: due + 60_000, client: 'claude', sessionUrl: null })
  })
})

describe('Run it now, from the Routines page', () => {
  const SESSION = JSON.stringify({ type: 'routine_fire', claude_code_session_id: 's1', claude_code_session_url: 'https://claude.ai/code/s1' })

  it('starts an Antwork-started routine once per minute, through the same claim as a due time', async () => {
    const id = await claudeRoutine()
    answer = () => ({ status: 200, body: SESSION })
    const now = Date.UTC(2026, 10, 9, 10, 15, 20)
    const first = await runRoutineNow('user1', 'ws1', id, now)
    expect(first).toMatchObject({ ok: true, outcome: 'fired' })
    const again = await runRoutineNow('user1', 'ws1', id, now + 10_000)
    expect(again).toMatchObject({ ok: true, outcome: 'already_fired' })
    expect(posts).toHaveLength(1)
    const run = routine(id).runs.find((r) => r.dueAt === Date.UTC(2026, 10, 9, 10, 15))
    expect(run).toMatchObject({ outcome: 'fired', sessionUrl: 'https://claude.ai/code/s1' })
  })

  it("refuses a routine the user's AI runs itself, a paused one, and a stranger", async () => {
    const own = await createRoutine('user1', 'ws1', base())
    if (!own.ok) throw new Error('setup')
    expect(await runRoutineNow('user1', 'ws1', own.routine.id)).toMatchObject({ ok: false, code: 'trigger_unavailable' })
    const id = await claudeRoutine()
    await updateRoutine('user1', 'ws1', id, { status: 'paused' })
    expect(await runRoutineNow('user1', 'ws1', id)).toMatchObject({ ok: false, code: 'routine_paused' })
    expect(await runRoutineNow('stranger', 'ws1', id)).toMatchObject({ ok: false, code: 'workspace_not_found' })
    expect(posts).toHaveLength(0)
  })
})

describe('the hourly check, for Antwork-started runs', () => {
  const r = (over: Partial<RoutineRun>): RoutineRun => ({ id: 'x', dueAt: 0, startedAt: null, client: null, postIds: [], scheduled: 0, published: 0, outcome: 'fired', firedAt: 0, ...over })

  it('a start the AI never picked up becomes no_callback; a firing run the queue gave up on becomes fire_failed', () => {
    const now = 10 * 3600_000
    const out = settleStaleFires([r({ firedAt: 0 }), r({ id: 'y', outcome: 'firing', dueAt: 0, firingUntil: null }), r({ id: 'z', firedAt: now - 1000 })], now)
    expect(out.runs.map((x) => x.outcome)).toEqual(['no_callback', 'fire_failed', 'fired'])
    expect(out.runs[1].fireError).toBe('gave_up')
  })

  it('openRun joins a fired run within the callback window only', () => {
    const run = r({ dueAt: 1000, firedAt: 1000 })
    expect(openRun([run], 1000 + 3600_000)).toBe(run)
    expect(openRun([run], 1000 + 4 * 3600_000)).toBeNull()
  })

  it('records the settled outcomes and re-queues the next fire', async () => {
    const id = await claudeRoutine()
    const due = enqueued[0].task.dueAt as number
    await fireRoutineDue({ routineId: id, dueAt: due, gen: 0 }, due)
    enqueued.length = 0
    const result = await markMissedRoutineRuns(due + 4 * 3600_000)
    expect(result.settled).toBe(1)
    expect(routine(id).runs.at(-1)!.outcome).toBe('no_callback')
    expect(enqueued).toHaveLength(1)
  })
})

describe('ChatGPT MCP Events', () => {
  const params = (over: Doc = {}) => ({
    name: 'routine.due',
    arguments: { routine_id: 'r1' },
    delivery: { mode: 'webhook', url: 'https://chatgpt.example/cb/1', secret: SECRET },
    ...over,
  })
  const echo = (_url: string, body: string) => ({ status: 200, body: JSON.stringify({ challenge: JSON.parse(body).challenge }) })

  beforeEach(() => {
    coll('routines').set('r1', { workspaceId: 'ws1', name: 'Weekly specials', brief: 'the brief', ownerId: 'owner1' })
  })

  it('lists routine.due with its schemas', () => {
    const r = listMcpEvents() as { result: { events: Array<{ name: string; inputSchema: Doc }> } }
    expect(r.result.events[0]).toMatchObject({ name: 'routine.due', inputSchema: { required: ['routine_id'] } })
  })

  it('checks the secret: whsec_ and 24 to 64 bytes', () => {
    expect(validEventSecret(SECRET)).toBe(true)
    expect(validEventSecret(`whsec_${Buffer.alloc(8).toString('base64')}`)).toBe(false)
    expect(validEventSecret('abc')).toBe(false)
  })

  it('keeps a subscription only after the callback echoes a signed challenge', async () => {
    answer = echo
    const res = await subscribeMcpEvent('user1', params(), 1000) as { result: Doc }
    const id = subscriptionId('user1', 'routine.due', 'r1', 'https://chatgpt.example/cb/1')
    expect(res.result).toMatchObject({ id, cursor: null, truncated: false })
    expect(typeof res.result.refreshBefore).toBe('string')
    const sent = posts[0]
    expect(JSON.parse(sent.body).type).toBe('verification')
    expect(sent.headers['X-MCP-Subscription-Id']).toBe(id)
    const key = Buffer.from(SECRET.slice(6), 'base64')
    const mac = createHmac('sha256', key).update(`${sent.headers['webhook-id']}.${sent.headers['webhook-timestamp']}.${sent.body}`).digest('base64')
    expect(sent.headers['webhook-signature']).toBe(`v1,${mac}`)
    expect(coll('mcp_event_subscriptions').get(id)!.secretSealed).not.toContain(SECRET)

    // A refresh with the same secret is not verified again.
    posts.length = 0
    expect(await subscribeMcpEvent('user1', params(), 2000)).toMatchObject({ result: { id } })
    expect(posts).toHaveLength(0)
  })

  it('refuses a callback that does not echo, a routine the user cannot reach, and a bad secret', async () => {
    answer = () => ({ status: 200, body: '{"challenge":"wrong"}' })
    expect(await subscribeMcpEvent('user1', params())).toMatchObject({ rpcError: { code: -32015 } })
    answer = echo
    expect(await subscribeMcpEvent('stranger', params())).toMatchObject({ rpcError: { code: -32602 } })
    expect(await subscribeMcpEvent('user1', params({ delivery: { url: 'https://x.example', secret: 'whsec_short' } }))).toMatchObject({ rpcError: { code: -32602 } })
    expect(store.get('mcp_event_subscriptions')?.size ?? 0).toBe(0)
  })

  it('delivers routine.due signed to live subscriptions, drops one that answers 410, and unsubscribes idempotently', async () => {
    answer = echo
    await subscribeMcpEvent('user1', params(), Date.now())
    await subscribeMcpEvent('user1', params({ delivery: { mode: 'webhook', url: 'https://chatgpt.example/cb/2', secret: SECRET } }), Date.now())
    posts.length = 0
    answer = (url) => ({ status: url.endsWith('/2') ? 410 : 200, body: '' })
    const doc = routine('r1')
    const out = await deliverRoutineDueEvents({ routineId: 'r1', doc, dueAt: 5000 })
    expect(out).toEqual({ subscriptions: 2, delivered: 1, retryable: false })
    const body = JSON.parse(posts[0].body)
    expect(body).toMatchObject({ eventId: 'evt_rt_r1_5000', name: 'routine.due', cursor: null, data: { routine_id: 'r1', name: 'Weekly specials' } })
    expect(posts[0].headers['webhook-id']).toBe('evt_rt_r1_5000')
    expect(store.get('mcp_event_subscriptions')!.size).toBe(1)

    expect(await unsubscribeMcpEvent('user1', params())).toEqual({ result: {} })
    expect(await unsubscribeMcpEvent('user1', params())).toEqual({ result: {} })
    expect(store.get('mcp_event_subscriptions')!.size).toBe(0)
  })
})

describe('the look-ahead for a ChatGPT routine (#3005)', () => {
  const HOUR = 3600_000
  const echo = (_url: string, body: string) => ({ status: 200, body: JSON.stringify({ challenge: JSON.parse(body).challenge }) })
  const subscribe = (id: string, now: number) =>
    subscribeMcpEvent('user1', { name: 'routine.due', arguments: { routine_id: id }, delivery: { mode: 'webhook', url: 'https://chatgpt.example/cb/1', secret: SECRET } }, now)

  async function chatgptRoutine(): Promise<{ id: string; due: number }> {
    const r = await createRoutine('user1', 'ws1', base({ trigger: { kind: 'chatgpt_events' } }))
    if (!r.ok) throw new Error(JSON.stringify(r))
    return { id: r.routine.id, due: enqueued[0].task.dueAt as number }
  }
  const listenEvents = () => captured.filter((c) => c.event === 'routine_not_listening')

  it('checks only an active ChatGPT routine with a run in the next two hours', async () => {
    const { id, due } = await chatgptRoutine()
    const doc = routine(id)
    expect(listenCheckDueAt(doc, due - LISTEN_CHECK_AHEAD_MS - 1)).toBeNull()
    expect(listenCheckDueAt(doc, due - HOUR)).toBe(due)
    expect(listenCheckDueAt({ ...doc, status: 'paused' }, due - HOUR)).toBeNull()
    expect(listenCheckDueAt({ ...doc, trigger: { kind: 'webhook' } }, due - HOUR)).toBeNull()
    expect(listenCheckDueAt({ ...doc, runs: [{ dueAt: due } as RoutineRun] }, due - HOUR)).toBeNull()
  })

  it('warns once ahead of a run nobody is listening for, and says so on the routine', async () => {
    const { id, due } = await chatgptRoutine()
    expect((await markMissedRoutineRuns(due - 3 * HOUR)).warned).toBe(0)
    expect(routine(id).listenWarning ?? null).toBeNull()

    expect((await markMissedRoutineRuns(due - 100 * 60_000)).warned).toBe(1)
    expect(routine(id).listenWarning).toMatchObject({ dueAt: due })
    expect(listenEvents()).toHaveLength(1)
    expect(listenEvents()[0].props).toMatchObject({ routine_id: id, trigger: 'chatgpt_events', minutes_ahead: 100, reason: 'no_subscriptions', ai_name: 'ChatGPT' })
    expect(serializeRoutine(id, routine(id), due - HOUR).warning).toEqual({ kind: 'chatgpt_not_listening', dueAt: new Date(due).toISOString() })

    // The next hourly check, same run: no second event.
    expect((await markMissedRoutineRuns(due - 40 * 60_000)).warned).toBe(0)
    expect(listenEvents()).toHaveLength(1)
  })

  it('says nothing while ChatGPT is subscribed, and a subscription expiring before the run counts as none', async () => {
    const { id, due } = await chatgptRoutine()
    answer = echo
    await subscribe(id, due - HOUR)
    expect((await markMissedRoutineRuns(due - HOUR)).warned).toBe(0)
    expect(routine(id).listenWarning ?? null).toBeNull()

    // Its refreshBefore now falls ten minutes before the run.
    const sub = [...coll('mcp_event_subscriptions').entries()][0]
    coll('mcp_event_subscriptions').set(sub[0], { ...sub[1], refreshBefore: new FakeTs(due - 10 * 60_000) })
    expect((await markMissedRoutineRuns(due - HOUR)).warned).toBe(1)
  })

  it('drops the warning the moment ChatGPT subscribes again, and when the trigger changes', async () => {
    const { id, due } = await chatgptRoutine()
    await markMissedRoutineRuns(due - HOUR)
    expect(routine(id).listenWarning).toBeTruthy()
    answer = echo
    await subscribe(id, due - 30 * 60_000)
    expect(routine(id).listenWarning).toBeNull()
    expect(serializeRoutine(id, routine(id), due - 30 * 60_000).warning).toBeNull()

    const other = await chatgptRoutine()
    await markMissedRoutineRuns(due - HOUR)
    expect(routine(other.id).listenWarning).toBeTruthy()
    await updateRoutine('user1', 'ws1', other.id, { trigger: { kind: 'own_scheduler' } })
    expect(routine(other.id).listenWarning).toBeNull()
  })

  it('after the run it warned about has passed, names the next one', async () => {
    const { id, due } = await chatgptRoutine()
    await markMissedRoutineRuns(due - HOUR)
    const shown = serializeRoutine(id, routine(id), due + HOUR).warning
    expect(shown?.kind).toBe('chatgpt_not_listening')
    expect(new Date(shown!.dueAt).getTime()).toBeGreaterThan(due)
  })
})

describe('the routine.due webhook', () => {
  it('queues routine.due to endpoints subscribed to it, and fails the run without one', async () => {
    const r = await createRoutine('user1', 'ws1', base({ trigger: { kind: 'webhook' } }))
    if (!r.ok) throw new Error('create failed')
    const due = enqueued[0].task.dueAt as number
    expect(await fireRoutineDue({ routineId: r.routine.id, dueAt: due, gen: 0 }, due)).toMatchObject({ outcome: 'fire_failed', reason: 'no_endpoints' })

    coll('webhook_endpoints').set('ep1', { workspaceId: 'ws1', status: 'active', events: ['routine.due'] })
    coll('webhook_endpoints').set('ep2', { workspaceId: 'ws1', status: 'active', events: ['post.failed'] })
    const next = due + 7 * 86_400_000
    expect(await fireRoutineDue({ routineId: r.routine.id, dueAt: next, gen: 0 }, next)).toMatchObject({ outcome: 'fired' })
    expect(webhookQueued[0].endpointIds).toEqual(['ep1'])
    expect(webhookQueued[0].event).toMatchObject({ type: 'routine.due', data: { routine: { id: r.routine.id, mode: 'schedule' } } })
  })

  it.each([
    [['acc1', 'yt'], ['acc1']],
    [['yt'], []],
  ])('leaves YouTube channels out of accountIds and still sends the event (%j)', async (accountIds, sent) => {
    coll('social_accounts').set('acc1', { workspaceId: 'ws1', platform: 'linkedin' })
    coll('social_accounts').set('yt', { workspaceId: 'ws1', platform: 'youtube' })
    coll('webhook_endpoints').set('ep1', { workspaceId: 'ws1', status: 'active', events: ['routine.due'] })
    const r = await createRoutine('user1', 'ws1', base({ trigger: { kind: 'webhook' }, accountIds }))
    if (!r.ok) throw new Error('create failed')
    const due = enqueued[0].task.dueAt as number
    expect(await fireRoutineDue({ routineId: r.routine.id, dueAt: due, gen: 0 }, due)).toMatchObject({ outcome: 'fired' })
    expect(webhookQueued[0].event).toMatchObject({ type: 'routine.due', data: { routine: { id: r.routine.id, accountIds: sent } } })
  })
})
