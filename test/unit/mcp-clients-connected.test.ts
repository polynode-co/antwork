/**
 * A connected AI is listed from the moment it connects (#3025).
 *
 * `GET /api/user/mcp-clients` is what the install panel polls to say
 * "connected" and to decide whether a handoff stalled. It listed
 * `oauth_clients where last_active_user_id == user`, a field the agent only
 * stamps on the client's first MCP request. ChatGPT makes none until the
 * connector is used in a chat, so a user who had just connected it was
 * missing, and `ai_connect_stalled` fired three minutes after a handoff that
 * had worked. The list is now the user's live refresh tokens, which the agent
 * writes when OAuth completes.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
const tokens: Doc[] = []
const clientDocs: Record<string, Doc> = {}
const queried: string[] = []

const ts = (iso: string) => ({ toDate: () => new Date(iso) })

jest.mock('@/lib/firebase-admin', () => {
  const db = {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: string) => ({
        get: async () => {
          queried.push(`${name}.${field}`)
          return { docs: tokens.filter((t) => t[field] === value).map((t) => ({ data: () => t })) }
        },
      }),
      doc: (id: string) => ({ collection: name, id }),
    }),
    getAll: async (...refs: Array<{ id: string }>) =>
      refs.map((ref) => ({ id: ref.id, exists: ref.id in clientDocs, data: () => clientDocs[ref.id] })),
  }
  return { adminDb: db }
})
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn(async () => ({ userId: 'user-1' })) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn() }))

import { GET } from '@/app/api/user/mcp-clients/route'

const FUTURE = '2099-01-01T00:00:00Z'
const PAST = '2020-01-01T00:00:00Z'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const list = async () => (await (await GET({ headers: new Headers() } as any)).json()).clients as Array<Record<string, unknown>>

beforeEach(() => {
  tokens.length = 0
  queried.length = 0
  for (const key of Object.keys(clientDocs)) delete clientDocs[key]
})

describe('GET /api/user/mcp-clients', () => {
  it('lists a client that has connected and not made a request yet', async () => {
    // What ChatGPT looks like right after OAuth: a grant, and a client doc
    // nobody has stamped with a user.
    tokens.push({ user_id: 'user-1', client_id: 'chatgpt-1', expires_at: ts(FUTURE) })
    clientDocs['chatgpt-1'] = { client_name: 'ChatGPT', created_at: ts('2026-11-18T12:00:20Z') }

    expect(await list()).toEqual([
      { clientId: 'chatgpt-1', clientName: 'ChatGPT', createdAt: '2026-11-18T12:00:20.000Z', connectedAt: null, lastActiveAt: null, surface: null },
    ])
  })

  it('says when this user connected: their oldest unexpired token, not the client registration', async () => {
    tokens.push(
      { user_id: 'user-1', client_id: 'c1', expires_at: ts(FUTURE), created_at: ts('2026-11-20T09:00:00Z') },
      { user_id: 'user-1', client_id: 'c1', expires_at: ts(FUTURE), created_at: ts('2026-11-18T09:00:00Z'), revoked_at: ts('2026-11-20T09:00:00Z') },
      { user_id: 'user-1', client_id: 'c1', expires_at: ts(PAST), created_at: ts('2026-10-01T09:00:00Z') }
    )
    clientDocs.c1 = { client_name: 'ChatGPT', created_at: ts('2026-01-01T00:00:00Z') }
    expect((await list())[0]).toMatchObject({ connectedAt: '2026-11-18T09:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' })
  })

  it('drops a grant ended from Settings', async () => {
    tokens.push({ user_id: 'user-1', client_id: 'c1', expires_at: ts(FUTURE), disconnected_at: ts('2026-11-20T09:00:00Z') })
    clientDocs.c1 = { client_name: 'Claude' }
    expect(await list()).toEqual([])
  })

  it('never asks who a client was last used by to decide who is connected', async () => {
    tokens.push({ user_id: 'user-1', client_id: 'c1', expires_at: ts(FUTURE) })
    clientDocs.c1 = { client_name: 'Claude' }
    await list()
    expect(queried).toEqual(['oauth_refresh_tokens.user_id'])
  })

  it('shows last use and surface only when they are this user’s', async () => {
    tokens.push(
      { user_id: 'user-1', client_id: 'mine', expires_at: ts(FUTURE) },
      { user_id: 'user-1', client_id: 'shared', expires_at: ts(FUTURE) }
    )
    clientDocs.mine = {
      client_name: 'Claude',
      last_active_user_id: 'user-1',
      last_active_at: ts('2026-11-19T10:00:00Z'),
      last_client_surface: 'claude_code',
    }
    clientDocs.shared = {
      client_name: 'ChatGPT',
      last_active_user_id: 'someone-else',
      last_active_at: ts('2026-11-20T10:00:00Z'),
      last_client_surface: 'chatgpt',
    }

    const clients = await list()
    expect(clients.find((c) => c.clientId === 'mine')).toMatchObject({ lastActiveAt: '2026-11-19T10:00:00.000Z', surface: 'claude_code' })
    expect(clients.find((c) => c.clientId === 'shared')).toMatchObject({ clientName: 'ChatGPT', lastActiveAt: null, surface: null })
  })

  it('drops a client whose grant was revoked or has expired', async () => {
    tokens.push(
      { user_id: 'user-1', client_id: 'revoked', expires_at: ts(FUTURE), revoked_at: ts('2026-11-19T00:00:00Z') },
      // A Firestore Timestamp, as the agent stores it: it used to read as never expiring.
      { user_id: 'user-1', client_id: 'expired', expires_at: ts(PAST) },
      { user_id: 'user-1', client_id: 'no-expiry' },
      { user_id: 'someone-else', client_id: 'theirs', expires_at: ts(FUTURE) }
    )
    for (const id of ['revoked', 'expired', 'no-expiry', 'theirs']) clientDocs[id] = { client_name: id }
    expect(await list()).toEqual([])
  })

  it('lists a client once however many tokens rotation left behind, and skips a deleted one', async () => {
    tokens.push(
      { user_id: 'user-1', client_id: 'c1', expires_at: ts(FUTURE), revoked_at: ts('2026-11-19T00:00:00Z') },
      { user_id: 'user-1', client_id: 'c1', expires_at: ts(FUTURE) },
      { user_id: 'user-1', client_id: 'c1', expires_at: FUTURE },
      { user_id: 'user-1', client_id: 'gone', expires_at: ts(FUTURE) }
    )
    clientDocs.c1 = { client_name: 'Cursor' }
    expect((await list()).map((c) => c.clientId)).toEqual(['c1'])
  })
})

describe('the stall check that reads this list', () => {
  const panel = readFileSync(join(process.cwd(), 'src/components/onboarding/install-panel.tsx'), 'utf8')

  it('asks the server again before reporting, and stays silent for the client it went to install', () => {
    const check = panel.slice(panel.indexOf('const live = await fetchClientsOnce()'), panel.indexOf('activation.aiConnectStalled('))
    expect(check).toContain('if (live === null) return')
    expect(check).toContain('matchMcpClient(c.clientName)?.id === attempt.clientId')
  })

  it('is stamped by the agent only on a request, which is why the list cannot use it', () => {
    const main = readFileSync(join(process.cwd(), 'agent-service/app/main.py'), 'utf8')
    const handler = main.slice(main.indexOf('async def _handle_authenticated('))
    expect(handler.indexOf('target=update_client_last_active')).toBeGreaterThan(-1)
    const callback = readFileSync(join(process.cwd(), 'agent-service/app/oauth/router.py'), 'utf8')
    expect(callback).not.toContain('update_client_last_active')
  })
})
