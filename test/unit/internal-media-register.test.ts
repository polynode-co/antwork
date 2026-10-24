/**
 * The internal `media-register` and `upload-ticket` routes: the library record
 * and the upload ticket for files the agent moves itself (MCP
 * `add_media(file=...)`, `add_media(upload=...)` and its `PUT /uploads/{ticket}`).
 *
 * `test/fixtures/media-register-contract.json` holds what the old Python
 * `register_media_record` wrote for each file (`expectedDoc`, `expectedType`).
 * The route writes `registerMedia`'s record, the one the web's upload and the
 * URL ingest write: the Python's fields, plus `size`, `uploadedBy`,
 * `usedInPosts` and `tags`, which the agent's records lacked.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  request: Doc
  expectedType: string
  expectedDoc: Doc
}

const fixture = JSON.parse(readFileSync(join(process.cwd(), 'test/fixtures/media-register-contract.json'), 'utf8')) as {
  cases: Case[]
}

const added: Doc[] = []
const created: Array<{ id: string; data: Doc }> = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      add: async (data: Doc) => {
        if (name !== 'media') throw new Error(`add on ${name}`)
        added.push(data)
        return { id: 'm-new' }
      },
      doc: (id: string) => ({
        create: async (data: Doc) => {
          if (name !== 'upload_tickets') throw new Error(`create on ${name}`)
          created.push({ id, data })
        },
      }),
    }),
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => '<server-time>' },
  Timestamp: { fromDate: (d: Date) => ({ __ts: d.toISOString() }) },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => actor === 'u1' && wid === 'ws-a'),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))

import { POST as registerRoute } from '@/app/api/internal/workspace/[workspaceId]/media-register/route'
import { POST as ticketRoute } from '@/app/api/internal/workspace/[workspaceId]/upload-ticket/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (route: any, body: unknown, workspaceId = 'ws-a') => {
  const res = await route({ json: async () => body }, { params: Promise.resolve({ workspaceId }) })
  return { status: res.status, body: (await res.json()) as Doc }
}

beforeEach(() => {
  added.length = 0
  created.length = 0
})

describe('media-register contract fixture (the old Python record)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    expect(await call(registerRoute, c.request)).toEqual({ status: 200, body: { mediaId: 'm-new', type: c.expectedType } })
    const [doc] = added
    const { uploadedAt, ...python } = c.expectedDoc
    expect(uploadedAt).toBe('<now>')
    expect(doc).toEqual({
      ...python,
      uploadedAt: expect.any(Date),
      // What every other library record carries, and the agent's did not.
      size: 0,
      uploadedBy: 'u1',
      usedInPosts: 0,
      tags: [],
    })
  })

  it('keeps the size the upload endpoint measured', async () => {
    await call(registerRoute, { ...fixture.cases[0].request, size: 1234 })
    expect(added[0].size).toBe(1234)
  })

  it('refuses a caller without the agent identity, an outsider and a bad body, writing nothing', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await call(registerRoute, fixture.cases[0].request)).status).toBe(401)
    expect((await call(registerRoute, { ...fixture.cases[0].request, actorId: 'u9' })).status).toBe(403)
    expect((await call(registerRoute, { ...fixture.cases[0].request, url: 'http://x/a.png' })).status).toBe(400)
    expect((await call(registerRoute, { actorId: 'u1', url: 'https://x/a.png' })).status).toBe(400)
    expect(added).toEqual([])
  })
})

describe('upload-ticket route', () => {
  it('writes the ticket mintUploadTicket writes, for the actor and the posts', async () => {
    const { status, body } = await call(ticketRoute, { actorId: 'u1', postIds: ['p1', 'p2'] })
    expect(status).toBe(200)
    expect(created).toHaveLength(1)
    expect(body.ticketId).toBe(created[0].id)
    expect(String(body.ticketId)).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(created[0].data).toEqual({
      uid: 'u1',
      wid: 'ws-a',
      post_ids: ['p1', 'p2'],
      expireAt: { __ts: body.expiresAt },
      used: false,
      createdAt: '<server-time>',
    })
  })

  it('refuses an outsider and more posts than one upload attaches to', async () => {
    expect((await call(ticketRoute, { actorId: 'u9', postIds: [] })).status).toBe(403)
    expect((await call(ticketRoute, { actorId: 'u1', postIds: Array.from({ length: 21 }, (_, i) => `p${i}`) })).status).toBe(400)
    expect(created).toEqual([])
  })
})
