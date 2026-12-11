/**
 * The internal `routines` route behind MCP `manage_routine`: OIDC only, one
 * engine with the Autopilot page (`src/lib/routines/routines.ts`), refusals
 * relayed with their code (and a nextStep where the model can act), and a
 * Claude routine token never answered back.
 */

const verifyGoogleOidcRequest = jest.fn()
const createRoutine = jest.fn()
const updateRoutine = jest.fn()
const deleteRoutine = jest.fn()
const listRoutines = jest.fn()
const runRoutineNow = jest.fn()

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: () => verifyGoogleOidcRequest() }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: (_e: unknown, _s: string, o: { body: unknown }) =>
    new Response(JSON.stringify(o.body), { status: 500, headers: { 'content-type': 'application/json' } }),
}))
jest.mock('@/lib/routines/routines', () => ({
  createRoutine: (...a: unknown[]) => createRoutine(...a),
  updateRoutine: (...a: unknown[]) => updateRoutine(...a),
  deleteRoutine: (...a: unknown[]) => deleteRoutine(...a),
  listRoutines: (...a: unknown[]) => listRoutines(...a),
  runRoutineNow: (...a: unknown[]) => runRoutineNow(...a),
}))
jest.mock('@/lib/routines/describe', () => ({
  describeRoutines: async (rs: Array<{ id: string }>) => rs.map((r) => ({ ...r, sentence: `sentence ${r.id}` })),
}))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/internal/workspace/[workspaceId]/routines/route'

const TOKEN = 'sk-ant-oat01-SECRETTOKENVALUE1234'
const routine = (id = 'r1') => ({
  id,
  workspaceId: 'ws1',
  trigger: { kind: 'claude_routine', fireUrl: 'https://api.anthropic.com/v1/claude_code/routines/trig_1/fire', tokenLast4: '1234' },
})

async function call(body: unknown) {
  const req = new NextRequest('http://x/api/internal/workspace/ws1/routines', { method: 'POST', body: JSON.stringify(body) })
  const res = await POST(req, { params: Promise.resolve({ workspaceId: 'ws1' }) })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

beforeEach(() => {
  jest.clearAllMocks()
  verifyGoogleOidcRequest.mockResolvedValue(true)
})

describe('internal routines route', () => {
  it('refuses a caller without the agent identity', async () => {
    verifyGoogleOidcRequest.mockResolvedValue(false)
    expect((await call({ actorId: 'u1', op: 'list' })).status).toBe(401)
    expect(listRoutines).not.toHaveBeenCalled()
  })

  it('creates through the engine and never answers the token back', async () => {
    createRoutine.mockResolvedValue({ ok: true, routine: routine() })
    const fields = { name: 'Weekly', trigger: { kind: 'claude_routine', fireUrl: 'x', token: TOKEN } }
    const res = await call({ actorId: 'u1', op: 'create', fields })
    expect(res.status).toBe(201)
    expect(createRoutine).toHaveBeenCalledWith('u1', 'ws1', fields)
    expect(res.body.routine).toMatchObject({ id: 'r1', sentence: 'sentence r1' })
    expect(JSON.stringify(res.body)).not.toContain(TOKEN)
  })

  it('pause and resume are status updates', async () => {
    updateRoutine.mockResolvedValue({ ok: true, routine: routine() })
    await call({ actorId: 'u1', op: 'pause', routineId: 'r1' })
    await call({ actorId: 'u1', op: 'resume', routineId: 'r1' })
    expect(updateRoutine.mock.calls.map((c) => c[3])).toEqual([{ status: 'paused' }, { status: 'active' }])
  })

  it('get answers one routine, or routine_not_found with the way back', async () => {
    listRoutines.mockResolvedValue({ ok: true, routines: [routine('r1')] })
    expect((await call({ actorId: 'u1', op: 'get', routineId: 'r1' })).body.routine).toMatchObject({ id: 'r1' })
    const missing = await call({ actorId: 'u1', op: 'get', routineId: 'nope' })
    expect(missing.status).toBe(404)
    expect(missing.body).toMatchObject({ error: 'routine_not_found' })
  })

  it('a plan refusal carries its code, upgradeUrl and a nextStep', async () => {
    createRoutine.mockResolvedValue({
      ok: false,
      code: 'routine_limit_reached',
      message: 'The Free plan keeps 1 routine.',
      upgradeUrl: 'https://antwork.io/billing?plan=pro&reason=routines&ref=routines',
    })
    const res = await call({ actorId: 'u1', op: 'create', fields: {} })
    expect(res.status).toBe(402)
    expect(res.body).toMatchObject({ error: 'routine_limit_reached', upgradeUrl: 'https://antwork.io/billing?plan=pro&reason=routines&ref=routines' })
    expect(String(res.body.nextStep)).toContain('https://antwork.io/billing?plan=pro&reason=routines&ref=routines')
  })

  it('a missing Claude token says the user connects it in Antwork, and asks for none', async () => {
    createRoutine.mockResolvedValue({ ok: false, code: 'invalid_routine', message: 'Paste the token.', param: 'trigger.token' })
    const res = await call({ actorId: 'u1', op: 'create', fields: {} })
    expect(res.body).toMatchObject({ error: 'invalid_routine', param: 'trigger.token' })
    expect(String(res.body.nextStep)).toMatch(/on the routine's page in Antwork/)
    expect(String(res.body.nextStep)).toMatch(/no tool takes them/)
    expect(String(res.body.nextStep)).not.toMatch(/give you/)
  })

  it('run_now on an own-schedule routine tells the AI to run it itself', async () => {
    runRoutineNow.mockResolvedValue({ ok: false, code: 'trigger_unavailable', message: 'Runs on your AI.' })
    listRoutines.mockResolvedValue({ ok: true, routines: [routine('r1')] })
    const res = await call({ actorId: 'u1', op: 'run_now', routineId: 'r1' })
    expect(res.status).toBe(409)
    expect(res.body).toMatchObject({ error: 'trigger_unavailable', routine: { id: 'r1' } })
    expect(String(res.body.nextStep)).toMatch(/get_post_context/)
  })

  it('validates the request shape', async () => {
    expect((await call({ op: 'list' })).status).toBe(400)
    expect((await call({ actorId: 'u1', op: 'explode' })).status).toBe(400)
    expect((await call({ actorId: 'u1', op: 'delete' })).body).toMatchObject({ error: 'invalid_arguments' })
  })
})
