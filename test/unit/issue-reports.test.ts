/**
 * MCP `report_issue` on the Next.js side: `reportIssue` in
 * `src/lib/issue-reports.ts` and the internal `issue-report` route. Here: the
 * bounded group key, that every report is an event, and the two throttles
 * that keep the admin inbox to one email per bug per hour.
 */
import { POST as route } from '@/app/api/internal/user/[userId]/issue-report/route'
import { issueGroupKey, reportIssue } from '@/lib/issue-reports'
import { sendAdminNotice } from '@/lib/admin-notice'
import { captureServer } from '@/lib/server-analytics'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { fileReport } from '@/lib/issue-tracker/file-report'

jest.mock('@/lib/admin-notice', () => ({ sendAdminNotice: jest.fn(async () => undefined) }))
jest.mock('@/lib/issue-tracker/file-report', () => ({
  ...jest.requireActual('@/lib/issue-tracker/file-report'),
  fileReport: jest.fn(async () => ({ filed: false, reason: 'unconfigured' })),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => Response.json({ error: 'failed' }, { status: 500 })),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: async () => ({ get: (k: string) => (k === 'email' ? 'a@b.co' : undefined) }) }) }),
  }),
}))

const notice = sendAdminNotice as jest.Mock
const capture = captureServer as jest.Mock

const FAILED_PUBLISH = [
  { tool: 'list_posts', at: '2026-11-02T10:00:00Z', ok: true },
  { tool: 'publish_post', at: '2026-11-02T10:01:00Z', ok: false, code: 'platform_error', message: 'Instagram said no' },
]

beforeEach(() => {
  __resetRateLimitForTests()
  notice.mockClear()
  capture.mockClear()
})

describe('issueGroupKey', () => {
  it('is the named tool and the last error code the trail saw for it', () => {
    expect(issueGroupKey({ toolName: 'publish_post', trail: FAILED_PUBLISH })).toBe('publish_post:platform_error')
  })

  it('falls back to the last failing call, then to general', () => {
    expect(issueGroupKey({ trail: FAILED_PUBLISH })).toBe('publish_post:platform_error')
    expect(issueGroupKey({ trail: [] })).toBe('general:no_error')
  })

  it('never carries free text a client spelled', () => {
    expect(issueGroupKey({ toolName: 'Publish post!! <b>', trail: [] })).toBe('general:no_error')
  })
})

describe('reportIssue', () => {
  const report = (userId = 'u1') =>
    reportIssue({ userId, whatHappened: 'Said published, not on Instagram', toolName: 'publish_post', trail: FAILED_PUBLISH })

  it('emails the report with its trail and records the event', async () => {
    const out = await report()
    expect(out).toMatchObject({ ok: true, emailed: true, groupKey: 'publish_post:platform_error' })
    expect(notice).toHaveBeenCalledTimes(1)
    const sent = notice.mock.calls[0][0]
    expect(sent.kind).toBe('mcp_issue_reported')
    expect(sent.subject).toBe('[MCP report] publish_post · platform_error')
    expect(sent.lines).toContainEqual(['User', 'a@b.co (u1)'])
    expect(sent.body).toContain('publish_post  error platform_error: Instagram said no')
    expect(capture).toHaveBeenCalledWith('u1', 'mcp_issue_reported', expect.objectContaining({ emailed: true }), undefined, { surface: 'mcp' })
  })

  it('emails one bug once an hour, and still counts the repeats', async () => {
    await report('u1')
    const second = await report('u2')
    expect(second).toMatchObject({ ok: true, emailed: false })
    expect(notice).toHaveBeenCalledTimes(1)
    expect(capture).toHaveBeenCalledTimes(2)
  })

  it('holds one user to five emails a day without silencing others', async () => {
    for (let i = 0; i < 5; i += 1) {
      await reportIssue({ userId: 'noisy', whatHappened: 'x', toolName: `tool_${i}`, trail: [] })
    }
    const sixth = await reportIssue({ userId: 'noisy', whatHappened: 'x', toolName: 'get_post', trail: [] })
    expect(sixth).toMatchObject({ emailed: false })
    const other = await reportIssue({ userId: 'someone', whatHappened: 'x', toolName: 'get_post', trail: [] })
    expect(other).toMatchObject({ emailed: true })
  })

  it('answers the tracker reference once filed, and still emails Iker with the issue', async () => {
    ;(fileReport as jest.Mock).mockResolvedValueOnce({
      filed: true,
      issueNumber: 42,
      url: 'https://github.com/polynode-co/antwork.io/issues/42',
      duplicate: false,
      reports: 1,
    })
    const out = await report()
    expect(out).toMatchObject({ ok: true, reference: 'AW-42', filed: true, emailed: true })
    expect(out.ok && out.message).toContain("we'll look at it")
    expect(out.ok && out.message).not.toContain('github.com')
    expect(notice.mock.calls[0][0].lines).toContainEqual(['Issue', 'https://github.com/polynode-co/antwork.io/issues/42'])
    expect(capture).toHaveBeenCalledWith('u1', 'mcp_issue_reported', expect.objectContaining({ filed: true, tracker_issue: 'AW-42' }), undefined, { surface: 'mcp' })
  })

  it('keeps the plain acknowledgement when the report could not be filed', async () => {
    const out = await report()
    expect(out).toMatchObject({ ok: true, filed: false })
    expect(out.ok && out.reference).toMatch(/^r_/)
    expect(notice.mock.calls[0][0].lines).toContainEqual(['Issue', 'not filed (unconfigured)'])
  })

  it('refuses a report with nothing in it', async () => {
    expect(await reportIssue({ userId: 'u1', whatHappened: '  ' })).toMatchObject({ ok: false, code: 'invalid_arguments' })
    expect(notice).not.toHaveBeenCalled()
  })
})

describe('POST /api/internal/user/[userId]/issue-report', () => {
  const call = (body: unknown) =>
    route(
      new Request('http://x/api/internal/user/u1/issue-report', { method: 'POST', body: JSON.stringify(body) }) as never,
      { params: Promise.resolve({ userId: 'u1' }) },
    )

  it('answers the reference', async () => {
    const res = await call({ whatHappened: 'broke', toolName: 'get_post' })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, emailed: true })
  })

  it('answers 400 invalid_arguments with no description', async () => {
    const res = await call({})
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_arguments')
  })

  it('refuses a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await call({ whatHappened: 'x' })).status).toBe(401)
  })
})
