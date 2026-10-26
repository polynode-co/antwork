/**
 * Media upload works on a developer's machine, and still fails loudly in prod.
 *
 * `/api/media/upload-url` mints a v4 signed URL so large videos go straight to
 * GCS and never touch Cloud Run's 32 MB request cap. Signing needs a
 * service-account identity, and `gcloud auth application-default login` gives a
 * USER credential — no `client_email`, unsignable, and no IAM grant changes
 * that. So every local upload answered:
 *
 *   POST /api/media/upload-url 500
 *   Error: Storage signing is not configured on this server
 *
 * Locally that is the ordinary setup, not a misconfiguration, so the route
 * points the client at `/api/media/upload`, which takes the bytes itself.
 * Deployed, an unsignable credential IS a misconfiguration and the 500 stays —
 * quietly proxying would hide it until someone posted a video.
 */

const canSignUrls = jest.fn()
const isWorkspaceMember = jest.fn()
const verifyAuthAndSubscription = jest.fn()
const save = jest.fn()
const getSignedUrl = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: jest.fn(),
  canSignUrls: (...a: unknown[]) => canSignUrls(...(a as [])),
  getAdminStorage: () => ({
    bucket: () => ({
      name: 'bucket.test',
      file: () => ({
        save: (...a: unknown[]) => save(...(a as [])),
        getSignedUrl: (...a: unknown[]) => getSignedUrl(...(a as [])),
      }),
    }),
  }),
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: (...a: unknown[]) => verifyAuthAndSubscription(...(a as [])),
}))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: (...a: unknown[]) => isWorkspaceMember(...(a as [])),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(
    async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
      new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

import { POST as uploadUrl } from '@/app/api/media/upload-url/route'
import { POST as upload } from '@/app/api/media/upload/route'
import { MAX_PROXY_UPLOAD_BYTES } from '@/lib/media/upload-contract'

const NODE_ENV = process.env.NODE_ENV

function setNodeEnv(value: string) {
  Object.defineProperty(process.env, 'NODE_ENV', { value, configurable: true })
}

const authorize = (body: unknown) =>
  uploadUrl({
    json: async () => body,
    headers: new Headers(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)

const sendBytes = (bytes: Buffer, headers: Record<string, string>) =>
  upload({
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    headers: new Headers(headers),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)

const VALID = {
  workspaceId: 'ws-1',
  fileName: 'clip.png',
  contentType: 'image/png',
  size: 2048,
  kind: 'media' as const,
}

beforeEach(() => {
  jest.clearAllMocks()
  verifyAuthAndSubscription.mockResolvedValue({ userId: 'user-1' })
  isWorkspaceMember.mockResolvedValue(true)
  getSignedUrl.mockResolvedValue(['https://storage.test/signed-put'])
  save.mockResolvedValue(undefined)
  setNodeEnv('development')
})

afterAll(() => setNodeEnv(NODE_ENV ?? 'test'))

describe('POST /api/media/upload-url', () => {
  it('signs when it can, whatever the environment', async () => {
    canSignUrls.mockResolvedValue(true)
    const res = await authorize(VALID)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.mode).toBe('signed')
    expect(body.uploadUrl).toBe('https://storage.test/signed-put')
    expect(body.publicUrl).toContain('bucket.test')
  })

  it('sends a developer to the fallback instead of a 500', async () => {
    canSignUrls.mockResolvedValue(false)
    const res = await authorize(VALID)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.mode).toBe('proxy')
    expect(body.uploadPath).toBe('/api/media/upload')
  })

  it('still refuses, loudly, when deployed', async () => {
    setNodeEnv('production')
    canSignUrls.mockResolvedValue(false)
    const res = await authorize(VALID)

    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Storage signing is not configured on this server')
  })

  it('keeps checking membership before it authorizes anything', async () => {
    canSignUrls.mockResolvedValue(false)
    isWorkspaceMember.mockResolvedValue(false)
    const res = await authorize(VALID)

    expect(res.status).toBe(403)
    // The fallback must not become a way past the check the signed path makes.
    expect(await res.json()).toEqual(
      expect.objectContaining({ error: expect.stringContaining('Forbidden') })
    )
  })
})

describe('POST /api/media/upload', () => {
  const headers = {
    'content-type': 'image/png',
    'x-workspace-id': 'ws-1',
    'x-file-name': 'clip.png',
    'x-upload-kind': 'media',
  }

  it('writes the bytes and returns a readable url', async () => {
    canSignUrls.mockResolvedValue(false)
    const res = await sendBytes(Buffer.from('bytes'), headers)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(save).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({ contentType: 'image/png', resumable: false })
    )
    expect(body.publicUrl).toContain('bucket.test')
    expect(body.path).toMatch(/^workspaces\/ws-1\/media\//)
  })

  it('does not exist on a server that can sign', async () => {
    // Otherwise it is a second, unsigned way into the bucket standing beside
    // the signed one for no reason.
    canSignUrls.mockResolvedValue(true)
    const res = await sendBytes(Buffer.from('bytes'), headers)
    expect(res.status).toBe(404)
    expect(save).not.toHaveBeenCalled()
  })

  it('does not exist in production', async () => {
    setNodeEnv('production')
    canSignUrls.mockResolvedValue(false)
    const res = await sendBytes(Buffer.from('bytes'), headers)
    expect(res.status).toBe(404)
    expect(save).not.toHaveBeenCalled()
  })

  it('refuses a non-member', async () => {
    canSignUrls.mockResolvedValue(false)
    isWorkspaceMember.mockResolvedValue(false)
    const res = await sendBytes(Buffer.from('bytes'), headers)
    expect(res.status).toBe(403)
    expect(save).not.toHaveBeenCalled()
  })

  it('refuses a content type the signed path would refuse', async () => {
    canSignUrls.mockResolvedValue(false)
    const res = await sendBytes(Buffer.from('bytes'), {
      ...headers,
      'content-type': 'application/zip',
    })
    expect(res.status).toBe(400)
    expect(save).not.toHaveBeenCalled()
  })

  it('caps what it will buffer', async () => {
    // These bytes sit in the server's memory rather than streaming past it,
    // which is the whole reason the signed path exists.
    canSignUrls.mockResolvedValue(false)
    const res = await sendBytes(Buffer.alloc(MAX_PROXY_UPLOAD_BYTES + 1), headers)
    expect(res.status).toBe(413)
    expect(save).not.toHaveBeenCalled()
  })
})
