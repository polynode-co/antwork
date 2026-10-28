/**
 * The monthly client-report email (`lib/client-links/report-email.ts`): last
 * month in Madrid, once per link and month (claimed before the send, given
 * back when the send fails), only for live links with an email and the
 * report scope, only while the owner has reports, and nothing for a month
 * with no posts.
 */

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { fromMillis: (ms: number) => ts(ms) } }))
function ts(ms: number) {
  return { toMillis: () => ms, toDate: () => new Date(ms) }
}

function docRef(collection: string, id: string) {
  return {
    id,
    get: async () => ({ id, exists: !!store[collection]?.[id], data: () => store[collection]?.[id] }),
    update: async (patch: Doc) => void Object.assign(store[collection][id], patch),
  }
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => docRef(name, id),
      where: (field: string, op: string, value: unknown) => ({
        get: async () => ({
          docs: Object.keys(store[name] ?? {})
            .filter((id) => {
              const v = store[name][id][field]
              return op === 'array-contains' ? Array.isArray(v) && v.includes(value) : v === value
            })
            .map((id) => ({ id, data: () => store[name][id] })),
        }),
      }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        update: (ref: { update: (p: Doc) => Promise<void> }, patch: Doc) => void ref.update(patch),
      }),
  }),
  getAdminAuth: () => ({ getUser: async () => ({ displayName: 'Iker' }) }),
}))

let reports = true
jest.mock('@/lib/billing/agency-features', () => ({
  hasFeature: async (_owner: string, feature: string) => (feature === 'reports' ? reports : true),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

let postsInMonth = 4
const loadClientReport = jest.fn(async () => ({
  posts: { value: postsInMonth, change: 1 },
  views: { value: 1200, basis: 'views', networks: ['instagram'], excluded: [], change: null },
  engagements: { value: 90, change: null },
}))
jest.mock('@/lib/client-links/report-data', () => ({
  loadClientReport: (...a: unknown[]) => loadClientReport(...(a as [])),
  reportPreparedBy: async () => 'Iker',
}))

const send = jest.fn<Promise<void>, unknown[]>(async () => undefined)
jest.mock('@/services/email-service', () => ({ EmailService: { sendClientReport: (...a: unknown[]) => send(...a) } }))

import { claimReportSlot, reportEmailMonth, sendMonthlyClientReports } from '@/lib/client-links/report-email'
import { sealClientLinkToken } from '@/lib/client-links/client-links'

// 08:00 Madrid on 1 November 2026 (CET, UTC+1).
const NOW = Date.UTC(2026, 10, 1, 7)

function link(over: Doc = {}): Doc {
  return {
    workspaceId: 'ws1',
    clientName: 'Maria',
    clientEmail: 'maria@nighthawk.example',
    tokenCipher: sealClientLinkToken('t'.repeat(43)),
    scopes: ['review', 'report'],
    createdBy: 'owner',
    locale: 'en',
    expiresAt: ts(NOW + 86_400_000),
    revokedAt: null,
    lastReportSentMonth: null,
    ...over,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  reports = true
  postsInMonth = 4
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  for (const key of Object.keys(store)) delete store[key]
  store.workspaces = { ws1: { ownerId: 'owner', name: 'Nighthawk Pizza' } }
})

it('reports on the month before, in Madrid', () => {
  expect(reportEmailMonth(NOW)).toBe('2026-10')
  // 23:30 UTC on 31 October is already 1 November in Madrid.
  expect(reportEmailMonth(Date.UTC(2026, 9, 31, 23, 30))).toBe('2026-10')
})

it('sends each link its report once, however many times the job runs', async () => {
  store.client_links = { l1: link() }
  const first = await sendMonthlyClientReports(NOW)
  expect(first).toMatchObject({ month: '2026-10', attempted: 1, sent: 1, failed: 0 })
  expect(send).toHaveBeenCalledTimes(1)
  const [to, data] = send.mock.calls[0] as [string, Record<string, unknown>]
  expect(to).toBe('maria@nighthawk.example')
  expect(data).toMatchObject({ workspaceName: 'Nighthawk Pizza', monthName: 'October', posts: 4, engagements: 90 })
  expect(data.reportUrl).toMatch(/\/client\/t{43}\/report\?month=2026-10$/)
  expect(store.client_links.l1.lastReportSentMonth).toBe('2026-10')

  const second = await sendMonthlyClientReports(NOW + 60_000)
  expect(second).toMatchObject({ attempted: 0, sent: 0, alreadySent: 1 })
  expect(send).toHaveBeenCalledTimes(1)
})

it('claims a link for a month only once, even when two runs race', async () => {
  store.client_links = { l1: link() }
  expect((await claimReportSlot('l1', '2026-10', NOW)).claimed).toBe(true)
  expect((await claimReportSlot('l1', '2026-10', NOW)).claimed).toBe(false)
  // Next month is a new claim.
  expect((await claimReportSlot('l1', '2026-11', NOW)).claimed).toBe(true)
})

it('gives the claim back when the send fails, so a retry sends it', async () => {
  store.client_links = { l1: link({ lastReportSentMonth: '2026-09' }) }
  send.mockRejectedValueOnce(new Error('resend down'))
  const failed = await sendMonthlyClientReports(NOW)
  expect(failed).toMatchObject({ attempted: 1, sent: 0, failed: 1 })
  expect(store.client_links.l1.lastReportSentMonth).toBe('2026-09')

  const retry = await sendMonthlyClientReports(NOW)
  expect(retry).toMatchObject({ sent: 1 })
  expect(store.client_links.l1.lastReportSentMonth).toBe('2026-10')
})

it('skips links without the report scope, without an email, revoked or expired', async () => {
  store.client_links = {
    noScope: link({ scopes: ['review'] }),
    noEmail: link({ clientEmail: null }),
    revoked: link({ revokedAt: ts(NOW - 1000) }),
    expired: link({ expiresAt: ts(NOW - 1000) }),
  }
  const run = await sendMonthlyClientReports(NOW)
  expect(run).toMatchObject({ attempted: 0, sent: 0 })
  expect(send).not.toHaveBeenCalled()
})

it('sends nothing when the owner plan has no reports', async () => {
  store.client_links = { l1: link() }
  reports = false
  const run = await sendMonthlyClientReports(NOW)
  expect(run.sent).toBe(0)
  expect(send).not.toHaveBeenCalled()
  expect(store.client_links.l1.lastReportSentMonth).toBeNull()
})

it('sends nothing for a month with no posts, and leaves the link unclaimed', async () => {
  store.client_links = { l1: link() }
  postsInMonth = 0
  const run = await sendMonthlyClientReports(NOW)
  expect(run).toMatchObject({ attempted: 0, sent: 0, skippedEmpty: 1 })
  expect(send).not.toHaveBeenCalled()
  expect(store.client_links.l1.lastReportSentMonth).toBeNull()
})

it('words the email in the link language', async () => {
  store.client_links = { l1: link({ locale: 'es' }) }
  await sendMonthlyClientReports(NOW)
  const data = send.mock.calls[0][1] as Record<string, unknown>
  expect(data).toMatchObject({ locale: 'es', monthName: 'octubre', views: { value: 1200, label: 'visualizaciones' } })
  expect(data.reportUrl).toMatch(/\/es\/client\//)
})
