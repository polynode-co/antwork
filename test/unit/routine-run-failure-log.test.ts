import { logRoutineRunFailure } from '@/lib/routines/run-failure-log'
import { log } from '@/lib/log'

jest.mock('@/lib/log', () => ({ log: { warn: jest.fn() } }))
jest.mock('@/lib/server-analytics', () => ({ isInternalUser: jest.fn(async (uid: string) => uid === 'iker') }))

const doc = (ownerId: string) => ({ ownerId, workspaceId: 'ws1', trigger: { kind: 'webhook' as const } })

describe('logRoutineRunFailure', () => {
  beforeEach(() => jest.clearAllMocks())

  it('marks an Antwork-side reason as ours', async () => {
    await logRoutineRunFailure({ routineId: 'r1', doc: doc('u1'), outcome: 'fire_failed', reason: 'gave_up', dueAt: 0 })
    expect(log.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ event: 'routine_run_failed', ours: true, internal: false }))
  })

  it('leaves a user-side reason unflagged, unless the routine is internal', async () => {
    await logRoutineRunFailure({ routineId: 'r1', doc: doc('u1'), outcome: 'no_callback', reason: 'no_callback', dueAt: 0 })
    expect(log.warn).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ ours: false, internal: false }))
    await logRoutineRunFailure({ routineId: 'r1', doc: doc('iker'), outcome: 'no_callback', reason: 'no_callback', dueAt: 0 })
    expect(log.warn).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ ours: false, internal: true }))
  })

  it('marks only an internal webhook routine as the canary', async () => {
    await logRoutineRunFailure({ routineId: 'r1', doc: doc('iker'), outcome: 'fire_failed', reason: 'no_endpoint', dueAt: 0 })
    expect(log.warn).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ internal: true, canary: true }))
    const own = { ownerId: 'iker', workspaceId: 'ws1', trigger: { kind: 'own_scheduler' as const } }
    await logRoutineRunFailure({ routineId: 'r2', doc: own, outcome: 'missed', reason: 'missed', dueAt: 0 })
    expect(log.warn).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ internal: true, canary: false, ours: false }))
    await logRoutineRunFailure({ routineId: 'r3', doc: doc('u1'), outcome: 'no_callback', reason: 'no_callback', dueAt: 0 })
    expect(log.warn).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ canary: false }))
  })
})
