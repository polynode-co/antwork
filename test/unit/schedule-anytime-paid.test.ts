/**
 * Scheduling window by plan (2026-11-07): Free up to 30 days ahead, every paid
 * plan any time. Cloud Tasks takes nothing past 30 days, so a far-off post is
 * stored with a `deferred:` task name and the hourly cron mints its task once
 * it is within range.
 */

const createTask = jest.fn(async () => [{ name: 'projects/p/locations/l/queues/q/tasks/t1' }])
const deleteTask = jest.fn(async () => [{}])
jest.mock('@google-cloud/tasks', () => ({
  CloudTasksClient: jest.fn().mockImplementation(() => ({
    createTask: (...a: unknown[]) => createTask(...(a as [])),
    deleteTask: (...a: unknown[]) => deleteTask(...(a as [])),
    queuePath: () => 'projects/p/locations/l/queues/q',
  })),
}))

const ownerDays = jest.fn<Promise<number | null>, [string | undefined]>()
jest.mock('@/lib/billing/analytics-access', () => ({
  ownerScheduleAheadDays: (owner: string | undefined) => ownerDays(owner),
}))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: async (_ws: string, actor: string) => `owner-of-${actor}`,
}))

type Doc = Record<string, unknown>
const store: Record<string, Doc> = {}
const updates: Array<{ id: string; data: Doc }> = []
jest.mock('@/lib/firebase-admin', () => {
  const { Timestamp } = jest.requireActual('firebase-admin/firestore')
  void Timestamp
  const ref = (id: string) => ({
    id,
    get: async () => ({ data: () => store[id] }),
  })
  return {
    getAdminDb: () => ({
      collection: () => ({
        where: (_f: string, _op: string, from: string) => ({
          where: (_f2: string, _op2: string, to: string) => ({
            limit: () => ({
              get: async () => {
                const docs = Object.entries(store)
                  .filter(([, d]) => typeof d.cloudTaskName === 'string' && d.cloudTaskName >= from && d.cloudTaskName < to)
                  .map(([id, d]) => ({ id, ref: ref(id), data: () => d }))
                return { size: docs.length, docs }
              },
            }),
          }),
        }),
      }),
      runTransaction: async (fn: (tx: unknown) => Promise<boolean>) =>
        fn({
          get: async (r: { id: string }) => ({ data: () => store[r.id] }),
          update: (r: { id: string }, data: Doc) => {
            updates.push({ id: r.id, data })
            Object.assign(store[r.id], data)
          },
        }),
    }),
  }
})

import { Timestamp } from 'firebase-admin/firestore'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { readFileSync } from 'fs'
import { join } from 'path'
import { isDeferredTaskName, isPickableDay, needsDeferredTask, TASK_DEFER_DAYS } from '@/lib/posts/schedule-window'
import { isBeyondOwnerHorizon, isBeyondWorkspaceHorizon, scheduleTooFarDetails } from '@/lib/posts/schedule-horizon'
import { mintDueDeferredTasks } from '@/lib/posts/deferred-tasks'
import { PLANS, resolvePlanEntitlements } from '@/lib/billing/entitlements'
import { compareRows } from '@/components/pricing/compare-rows'

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-11-07T12:00:00Z')
const inDays = (d: number, from: Date = now) => new Date(from.getTime() + d * DAY)

beforeAll(() => {
  process.env.NEXT_PUBLIC_PROJECT_ID = 'p'
  process.env.NEXT_PUBLIC_LOCATION = 'l'
  process.env.CLOUD_TASKS_POSTS_SCHEDULER_QUEUE = 'q'
  process.env.CLOUD_TASKS_SERVICE_ACCOUNT = 'sa@p.iam.gserviceaccount.com'
  process.env.CLOUD_TASKS_TARGET_URL = 'https://app.example'
  // CloudTasksService reads its config when the module loads, before this
  // runs. Locally `.env` hides that; the deploy's verify step has no `.env`.
  Object.assign(CloudTasksService as unknown as Record<string, string>, { projectId: 'p', location: 'l', queue: 'q' })
})

beforeEach(() => {
  createTask.mockClear()
  deleteTask.mockClear()
  ownerDays.mockReset()
  updates.length = 0
  for (const k of Object.keys(store)) delete store[k]
})

describe('plans', () => {
  it('Free schedules 30 days ahead, every paid plan any time', () => {
    expect(PLANS.free.scheduleAheadDays).toBe(30)
    for (const plan of ['builder', 'business', 'scale', 'agency'] as const) expect(PLANS[plan].scheduleAheadDays).toBeNull()
    expect(resolvePlanEntitlements({}).scheduleAheadDays).toBe(30)
    expect(resolvePlanEntitlements({ accountAllowance: null }).scheduleAheadDays).toBeNull()
  })

  it('the compare table has the row', () => {
    const row = compareRows().find((r) => r.key === 'scheduleAhead')!
    expect(row.cells.free).toEqual({ kind: 'days', value: 30 })
    expect(row.cells.builder).toEqual({ kind: 'word', word: 'anytime' })
    expect(row.cells.agency).toEqual({ kind: 'word', word: 'anytime' })
  })
})

describe('the window', () => {
  it('never looks the owner up for a time inside 30 days', async () => {
    expect(await isBeyondOwnerHorizon(inDays(29), 'u1', now)).toBe(false)
    expect(ownerDays).not.toHaveBeenCalled()
  })

  it('refuses past 30 days on Free and allows any time on a paid plan', async () => {
    ownerDays.mockResolvedValueOnce(30)
    expect(await isBeyondOwnerHorizon(inDays(45), 'free-user', now)).toBe(true)
    ownerDays.mockResolvedValueOnce(null)
    expect(await isBeyondOwnerHorizon(inDays(400), 'paid-user', now)).toBe(false)
  })

  it('checks a new post against the workspace billing owner', async () => {
    ownerDays.mockResolvedValueOnce(null)
    expect(await isBeyondWorkspaceHorizon(inDays(90), 'ws1', 'member1', now)).toBe(false)
    expect(ownerDays).toHaveBeenCalledWith('owner-of-member1')
  })

  it('the refusal names Free, the latest time and the upgrade link', () => {
    const r = scheduleTooFarDetails(now)
    expect(r.maxDays).toBe(30)
    expect(r.latestAt).toBe(inDays(30).toISOString())
    expect(r.message).toMatch(/Free/)
    expect(r.message).toMatch(/any time/)
    expect(r.upgradeUrl).toMatch(/\/billing\?plan=pro&reason=schedule_ahead&ref=schedule_ahead$/)
  })
})

describe('Cloud Tasks', () => {
  it('creates a task for a post inside the defer window', async () => {
    const name = await CloudTasksService.schedulePost('p1', inDays(10, new Date()), 'linkedin')
    expect(createTask).toHaveBeenCalledTimes(1)
    expect(isDeferredTaskName(name)).toBe(false)
  })

  it('defers a post further out than Cloud Tasks accepts, without a task', async () => {
    const name = await CloudTasksService.schedulePost('p2', inDays(TASK_DEFER_DAYS + 5, new Date()), 'linkedin')
    expect(name).toBe('deferred:p2')
    expect(createTask).not.toHaveBeenCalled()
  })

  it('publish-now is never deferred', async () => {
    await CloudTasksService.schedulePost('p3', inDays(90, new Date()), 'linkedin', true)
    expect(createTask).toHaveBeenCalledTimes(1)
  })

  it('cancelling a deferred post touches no task', async () => {
    expect(await CloudTasksService.cancelScheduledPost('deferred:p2')).toBe(true)
    expect(deleteTask).not.toHaveBeenCalled()
  })

  it('needsDeferredTask is the 28-day line', () => {
    expect(needsDeferredTask(inDays(27), now)).toBe(false)
    expect(needsDeferredTask(inDays(29), now)).toBe(true)
  })
})

describe('mintDueDeferredTasks', () => {
  it('mints posts now within range and leaves the far ones deferred', async () => {
    const real = new Date()
    store.near = { status: 'scheduled', platform: 'x', cloudTaskName: 'deferred:near', scheduledFor: Timestamp.fromDate(inDays(20, real)) }
    store.far = { status: 'scheduled', platform: 'x', cloudTaskName: 'deferred:far', scheduledFor: Timestamp.fromDate(inDays(60, real)) }
    store.other = { status: 'scheduled', platform: 'x', cloudTaskName: 'projects/p/tasks/x', scheduledFor: Timestamp.fromDate(inDays(5, real)) }

    const run = await mintDueDeferredTasks(real)
    expect(run).toEqual({ deferred: 2, minted: 1, skipped: 0 })
    expect(createTask).toHaveBeenCalledTimes(1)
    expect(store.near.cloudTaskName).toBe('projects/p/locations/l/queues/q/tasks/t1')
    expect(store.far.cloudTaskName).toBe('deferred:far')
  })

  it('skips a deferred post that is no longer scheduled', async () => {
    const real = new Date()
    store.gone = { status: 'draft', platform: 'x', cloudTaskName: 'deferred:gone', scheduledFor: Timestamp.fromDate(inDays(3, real)) }
    const run = await mintDueDeferredTasks(real)
    expect(run.minted).toBe(0)
    expect(createTask).not.toHaveBeenCalled()
  })
})

describe('the web date pickers (#3591)', () => {
  const now = new Date(2026, 10, 28, 18, 0)
  const day = (offset: number) => new Date(2026, 10, 28 + offset)

  it('Free offers today through day 30, never the past', () => {
    expect(isPickableDay(day(-1), 30, now)).toBe(false)
    expect(isPickableDay(day(0), 30, now)).toBe(true)
    expect(isPickableDay(day(30), 30, now)).toBe(true)
    expect(isPickableDay(day(31), 30, now)).toBe(false)
  })

  it('a paid plan, or a plan the browser cannot read, offers any future day', () => {
    expect(isPickableDay(day(45), null, now)).toBe(true)
    expect(isPickableDay(day(400), null, now)).toBe(true)
    expect(isPickableDay(day(-1), null, now)).toBe(false)
  })

  it('the pickers read the plan instead of a fixed 30 days', () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    const picker = read('src/components/workspace/compose/date-time-picker.tsx')
    expect(picker).not.toMatch(/getDate\(\)\s*\+\s*30/)
    expect(picker).toContain('useScheduleAheadDays()')
    expect(read('src/components/workspace/compose/mobile-compose.tsx')).toContain('max={lastDay}')
  })
})
