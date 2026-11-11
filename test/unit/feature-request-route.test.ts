/**
 * The sidebar's "Request feature" and "Report issue" endpoint: signed-in only,
 * emailed to Iker with the user as reply-to, limited per user and kind.
 */

import { POST } from '@/app/api/user/feature-request/route'
import { EmailService } from '@/services/email-service'
import { captureServer } from '@/lib/server-analytics'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

jest.mock('@/services/email-service', () => ({ EmailService: { sendFeatureRequest: jest.fn() } }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn() }))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn() }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

const send = EmailService.sendFeatureRequest as jest.Mock
const auth = verifyAuthOrRespond as jest.Mock

let uid = 0
const post = (body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body, headers: new Headers() } as any)

describe('POST /api/user/feature-request', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    __resetRateLimitForTests()
    const userId = `uid-${++uid}`
    auth.mockResolvedValue({ userId, decodedToken: { email: 'marta@estudio.example', name: 'Marta' } })
  })

  it('emails the request with the user as sender and counts it', async () => {
    const res = await post({ request: 'Post a PDF to LinkedIn as a carousel', why: 'Saves me an hour', workspaceId: 'ws1' })
    expect(res.status).toBe(200)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'marta@estudio.example', request: 'Post a PDF to LinkedIn as a carousel', why: 'Saves me an hour', workspaceId: 'ws1' })
    )
    expect(captureServer).toHaveBeenCalledWith(expect.stringMatching(/^uid-/), 'feature_request_sent', expect.objectContaining({ has_why: true }))
  })

  it('sends an issue report as its own kind, with the page, and counts it apart', async () => {
    const res = await post({ kind: 'issue', request: 'My LinkedIn post never went out', why: 'It to publish', page: '/en/workspace/ws1/posts' })
    expect(res.status).toBe(200)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'issue', page: '/en/workspace/ws1/posts', request: 'My LinkedIn post never went out' })
    )
    expect(captureServer).toHaveBeenCalledWith(expect.stringMatching(/^uid-/), 'issue_report_sent', expect.objectContaining({ has_why: true }))
  })

  it('treats an unknown kind as a feature request', async () => {
    await post({ kind: 'nonsense', request: 'Post a PDF to LinkedIn as a carousel' })
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'feature', page: null }))
  })

  it('limits feature requests and issue reports separately', async () => {
    for (let i = 0; i < 5; i++) expect((await post({ request: `Feature idea number ${i}` })).status).toBe(200)
    expect((await post({ kind: 'issue', request: 'Something broke just now' })).status).toBe(200)
  })

  it('refuses a request that is too short', async () => {
    const res = await post({ request: 'hi' })
    expect(res.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it('passes through an auth failure untouched', async () => {
    const { NextResponse } = jest.requireActual('next/server')
    auth.mockResolvedValue(NextResponse.json({ error: 'unauthorized' }, { status: 401 }))
    const res = await post({ request: 'Post a PDF to LinkedIn as a carousel' })
    expect(res.status).toBe(401)
    expect(send).not.toHaveBeenCalled()
  })

  it('limits one user to five an hour', async () => {
    for (let i = 0; i < 5; i++) expect((await post({ request: `Feature idea number ${i}` })).status).toBe(200)
    expect((await post({ request: 'Feature idea number six' })).status).toBe(429)
  })

  it('reports a failed send as an error', async () => {
    send.mockRejectedValueOnce(new Error('resend down'))
    const res = await post({ request: 'Post a PDF to LinkedIn as a carousel' })
    expect(res.status).toBe(500)
    expect(captureServer).not.toHaveBeenCalled()
  })
})
