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
})
