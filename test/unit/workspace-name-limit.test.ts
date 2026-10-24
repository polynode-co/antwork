/**
 * A workspace name is capped at 60 characters on the server, not only in the
 * browser's `maxLength`.
 *
 * `POST /api/workspaces` (the browser) and the internal route the agent
 * service calls both stored whatever length they were sent, so a direct API
 * call could save a name no field can display or edit.
 */

const createWorkspaceForUser = jest.fn()
const verifyAuthOrRespond = jest.fn()

jest.mock('@/lib/workspace-provisioning', () => ({
  createWorkspaceForUser: (...a: unknown[]) => createWorkspaceForUser(...(a as [])),
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: (...a: unknown[]) => verifyAuthOrRespond(...(a as [])),
}))
jest.mock('@/lib/oidc-auth', () => ({
  verifyGoogleOidcRequest: jest.fn(async () => true),
}))
jest.mock('@/lib/signup-gate', () => ({ isSignupHeldError: () => false }))
jest.mock('@/lib/rate-limit', () => ({ callerIp: () => null }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(
    async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
      new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

import { POST as createFromBrowser } from '@/app/api/workspaces/route'
import { POST as createFromAgent } from '@/app/api/internal/user/[userId]/workspace/route'
import { WORKSPACE_NAME_MAX_LENGTH, workspaceNameTooLong } from '@/lib/workspace-name-limit'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as any
const params = { params: Promise.resolve({ userId: 'user-1' }) }

beforeEach(() => {
  jest.clearAllMocks()
  verifyAuthOrRespond.mockResolvedValue({ userId: 'user-1' })
  createWorkspaceForUser.mockResolvedValue({ workspaceId: 'ws-1', name: 'x', adopted: false })
})

describe('workspace name limit', () => {
  it('is 60', () => {
    expect(WORKSPACE_NAME_MAX_LENGTH).toBe(60)
    expect(workspaceNameTooLong('a'.repeat(60))).toBeNull()
    expect(workspaceNameTooLong('a'.repeat(61))?.code).toBe('workspace_name_too_long')
    expect(workspaceNameTooLong(null)).toBeNull()
  })

  it.each([
    ['browser', (body: unknown) => createFromBrowser(req(body))],
    ['agent service', (body: unknown) => createFromAgent(req(body), params)],
  ])('the %s route refuses 61 characters before creating anything', async (_name, call) => {
    const res = await call({ name: 'a'.repeat(61) })
    expect(res.status).toBe(400)
    // The browser's body carries `code`; the agent's route answers a machine code in `error`.
    const body = await res.json()
    expect(body.code ?? body.error).toBe('workspace_name_too_long')
    expect(createWorkspaceForUser).not.toHaveBeenCalled()
  })

  it.each([
    ['browser', (body: unknown) => createFromBrowser(req(body))],
    ['agent service', (body: unknown) => createFromAgent(req(body), params)],
  ])('the %s route accepts exactly 60, measured after trimming', async (_name, call) => {
    const res = await call({ name: `  ${'a'.repeat(60)}  ` })
    expect(res.status).toBe(200)
    expect(createWorkspaceForUser).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'a'.repeat(60) })
    )
  })
})
