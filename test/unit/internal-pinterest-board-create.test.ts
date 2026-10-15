/**
 * Creating a Pinterest board for an MCP draft.
 *
 * The composer's "Create board" dialog and the agent service's internal route
 * share `createPinterestBoard`, so a board made from the post card or by the
 * model is made the same way the web makes it. Pinned here: the helper posts
 * to Pinterest's v5 boards endpoint and formats the board; the internal route
 * needs OIDC, stays inside the workspace, and relays Pinterest's refusal as a
 * machine code the agent reads as a refusal rather than a failure.
 */

import { POST } from '@/app/api/internal/workspace/[workspaceId]/pinterest-boards/create/route'
import { createPinterestBoard, PinterestBoardCreateError } from '@/lib/platforms/pinterest/boards'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'

let stored: Record<string, unknown> | undefined
const get = jest.fn(async () => ({ exists: stored !== undefined, id: 'acc-pin', data: () => stored }))
const doc = jest.fn(() => ({ get }))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn(() => ({ doc })) })),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => 'agent') }))
jest.mock('@/lib/platforms/common/token-utils', () => ({
  ensureValidToken: jest.fn(async () => 'pin-token'),
}))
jest.mock('@/lib/platforms/pinterest/token', () => ({
  getPinterestApiBaseUrl: () => 'https://api.pinterest.com',
  refreshPinterestToken: jest.fn(),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

type FetchCall = { url: string; init?: RequestInit }

function mockFetch(page: { ok: boolean; status?: number; body: unknown }) {
  const calls: FetchCall[] = []
  global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return {
      ok: page.ok,
      status: page.status ?? (page.ok ? 200 : 500),
      json: async () => page.body,
      text: async () => (typeof page.body === 'string' ? page.body : JSON.stringify(page.body)),
    } as Response
  }) as unknown as typeof fetch
  return calls
}

const create = (body: Record<string, unknown>) =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body } as any,
    { params: Promise.resolve({ workspaceId: 'ws-1' }) },
  )

beforeEach(() => {
  jest.clearAllMocks()
  stored = { workspaceId: 'ws-1', platform: 'pinterest', accessToken: 'pin-token' }
})

describe('createPinterestBoard', () => {
  it('posts the trimmed name to the v5 boards endpoint, public by default', async () => {
    const calls = mockFetch({ ok: true, body: { id: 'b9', name: 'Bread' } })
    const board = await createPinterestBoard('tok', { name: '  Bread ' })
    expect(calls[0].url).toBe('https://api.pinterest.com/v5/boards')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ name: 'Bread', description: '', privacy: 'PUBLIC' })
    expect(board).toEqual({ id: 'b9', name: 'Bread', description: '' })
  })

  it("throws Pinterest's reason when it refuses", async () => {
    mockFetch({ ok: false, status: 409, body: { code: 58, message: 'You already have a board with this name.' } })
    const error = await createPinterestBoard('tok', { name: 'Bread' }).catch((e) => e)
    expect(error).toBeInstanceOf(PinterestBoardCreateError)
    expect(error.reason).toBe('You already have a board with this name.')
    expect(error.isAuthFailure).toBe(false)
  })
})

describe('POST /api/internal/workspace/[workspaceId]/pinterest-boards/create', () => {
  it('needs the agent service OIDC token', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(null)
    const res = await create({ accountId: 'acc-pin', name: 'Bread' })
    expect(res.status).toBe(401)
  })

  it('creates the board and returns it', async () => {
    mockFetch({ ok: true, body: { id: 'b9', name: 'Bread' } })
    const res = await create({ accountId: 'acc-pin', name: 'Bread' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ board: { id: 'b9', name: 'Bread', description: '' } })
  })

  it('refuses an account from another workspace', async () => {
    stored = { workspaceId: 'ws-other', platform: 'pinterest' }
    const calls = mockFetch({ ok: true, body: {} })
    const res = await create({ accountId: 'acc-pin', name: 'Bread' })
    expect(res.status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  it('refuses an empty name', async () => {
    const res = await create({ accountId: 'acc-pin', name: '  ' })
    expect(res.status).toBe(400)
  })

  it("relays Pinterest's refusal as a machine code with its reason", async () => {
    mockFetch({ ok: false, status: 409, body: { code: 58, message: 'You already have a board with this name.' } })
    const res = await create({ accountId: 'acc-pin', name: 'Bread' })
    const body = await res.json()
    expect(res.status).toBe(502)
    // agent-service/app/mcp/nextjs_client.py: _MACHINE_CODE
    expect(body.error).toMatch(/^[a-z][a-z0-9_]{0,39}$/)
    expect(body.error).toBe('pinterest_board_create_failed')
    expect(body.message).toContain('You already have a board with this name.')
    expect(body.reconnect).toBe(false)
  })

  it('says to reconnect when Pinterest rejects the token', async () => {
    mockFetch({ ok: false, status: 401, body: { code: 2, message: 'Authentication failed.' } })
    const body = await (await create({ accountId: 'acc-pin', name: 'Bread' })).json()
    expect(body.reconnect).toBe(true)
    expect(body.message).toMatch(/reconnect Pinterest/)
  })
})
