/**
 * `performanceTable` behind the internal `performance-table` route: MCP
 * `get_performance` once `PERFORMANCE_VIA_NEXT` is on.
 *
 * `test/fixtures/performance-table-contract.json` holds `buildWorkspacePerformance`
 * reports and the tool calls. `route` is this route's answer, written here with
 * `PERFORMANCE_CONTRACT_WRITE=1`; the pytest records the tool result through the
 * old Python shaping (`expected`) and requires the tool fed `route` to equal it.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/performance-table-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  actorId: string
  workspaceId: string
  reports: Record<string, Doc>
  cases: Array<{ name: string; report: string; request: Doc; route?: { status: number; body: Doc } }>
}
const RECORD = process.env.PERFORMANCE_CONTRACT_WRITE === '1'

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId), isWorkspaceMember: jest.fn(async (a: string) => a === 'user-1') }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
jest.mock('@/lib/metrics/performance', () => ({ buildWorkspacePerformance: jest.fn() }))
// The analytics gate reads the workspace owner and their plan; this contract
// is about the table, so the owner has analytics and no Firestore is touched.
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: async () => ({ data: () => ({ ownerId: 'owner-1' }) }) }) }),
    // The stored platform reads (`loadReadbackGaps`): none here.
    getAll: async () => [],
  }),
}))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasAnalytics: jest.fn(async () => true) }))
jest.mock('@/lib/metrics/engagement-history', () => ({
  ...jest.requireActual('@/lib/metrics/engagement-history'),
  workspaceEngagementHistory: jest.fn(),
  workspaceFollowerHistory: jest.fn(),
}))
jest.mock('@/lib/metrics/account-daily', () => ({ accountDailyRows: jest.fn(async () => null) }))
jest.mock('@/lib/metrics/performance-findings', () => ({ buildPerformanceFindings: jest.fn(async () => ({ timezone: 'UTC' })) }))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/performance-table/route'
import { buildWorkspacePerformance } from '@/lib/metrics/performance'
import { workspaceEngagementHistory, workspaceFollowerHistory } from '@/lib/metrics/engagement-history'
import { buildPerformanceFindings } from '@/lib/metrics/performance-findings'
import { accountDailyRows } from '@/lib/metrics/account-daily'
import { TOOL_RESULT_CHAR_BUDGET } from '@/lib/metrics/performance-series'

const build = buildWorkspacePerformance as jest.Mock
const call = (body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ workspaceId: fixture.workspaceId }) })

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-23T15:00:00Z')))
afterAll(() => {
  jest.restoreAllMocks()
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})

describe('performance-table contract fixture', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_n, c) => {
    build.mockResolvedValueOnce(structuredClone(fixture.reports[c.report]))
    const res = await call({ actorId: fixture.actorId, ...c.request })
    const answer = { status: res.status, body: (await res.json()) as Doc }
    const days = c.request.days as number
    const [wid, query] = build.mock.calls.at(-1)!
    expect(wid).toBe(fixture.workspaceId)
    expect(query.limit).toBe(200)
    expect(query.platform).toBe(c.request.platform)
    expect(query.from.toISOString()).toBe(new Date(Date.UTC(2026, 9, 23 - (days - 1))).toISOString())
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })
})

describe('performance-table route', () => {
  it.each([[{ days: 30, limit: 30 }], [{ actorId: 'user-1', days: 0, limit: 30 }], [{ actorId: 'user-1', days: 30, limit: 51 }]])(
    'refuses %j',
    async (body) => {
      expect((await call(body)).status).toBe(400)
    },
  )

  it('refuses a non-member', async () => {
    expect((await call({ actorId: 'x', days: 30, limit: 30 })).status).toBe(403)
  })
})

describe('performance-table with report (get_performance since 2026-10-30)', () => {
  const report = () => ({
    ...structuredClone(fixture.reports[fixture.cases[0].report]),
    accounts: [{ id: 'acc_li', platform: 'linkedin', isActive: true }],
  })
  const history = {
    schema: { fields: [] },
    rows: [
      { date: '2026-10-22', platform: 'linkedin', likes: 3 },
      { date: '2026-10-22', platform: 'x', likes: 1 },
      { date: '2026-10-22', platform: 'all', likes: 4 },
    ],
    rowCount: 3,
    platformTotals: { linkedin: { likes: 3 } },
    startDate: '2026-09-24',
    endDate: '2026-10-23',
    followers: {
      schema: { fields: [] },
      rows: [
        { date: '2026-10-22', accountId: 'acc_li', platform: 'linkedin', followers: 10 },
        { date: '2026-10-22', accountId: 'acc_x', platform: 'x', followers: 5 },
      ],
      rowCount: 2,
    },
  }

  it('without report the answer is the table alone and nothing else is read', async () => {
    build.mockResolvedValueOnce(report())
    const body = (await (await call({ actorId: fixture.actorId, days: 30, limit: 30 })).json()) as Doc
    expect(body.findings).toBeUndefined()
    expect(build.mock.calls.at(-1)![1].compare).toBeUndefined()
    expect(workspaceEngagementHistory).not.toHaveBeenCalled()
  })

  it('adds the daily and follower tables and the findings, narrowed to the account', async () => {
    build.mockResolvedValueOnce(report())
    ;(workspaceEngagementHistory as jest.Mock).mockResolvedValueOnce(structuredClone(history))
    const res = await call({ actorId: fixture.actorId, days: 30, limit: 30, report: true, accountId: 'acc_li' })
    const body = (await res.json()) as Doc & { daily: Doc; followers: Doc }
    expect(res.status).toBe(200)
    expect(build.mock.calls.at(-1)![1]).toMatchObject({ compare: true, accountId: 'acc_li' })
    expect(workspaceEngagementHistory).toHaveBeenCalledWith(fixture.workspaceId, { days: 30 })
    expect(body.daily.rows).toEqual([{ date: '2026-10-22', platform: 'linkedin', likes: 3 }])
    expect(body.followers.rows).toEqual([{ date: '2026-10-22', accountId: 'acc_li', platform: 'linkedin', followers: 10 }])
    expect(body.findings).toEqual({ timezone: 'UTC' })
    expect((buildPerformanceFindings as jest.Mock).mock.calls.at(-1)![0]).toMatchObject({ accountId: 'acc_li', actorId: fixture.actorId })
    expect(body.rows).toBeDefined()
  })

  // One read after another made some loads of this route slow (#267): the
  // reads that do not depend on each other start together.
  it('starts the report and the per-day history together, then the findings and the account rows together', async () => {
    let releaseReport!: (r: Doc) => void
    build.mockReturnValueOnce(new Promise((resolve) => (releaseReport = resolve)))
    let releaseFindings!: (f: Doc) => void
    ;(workspaceEngagementHistory as jest.Mock).mockClear().mockResolvedValueOnce(structuredClone(history))
    ;(buildPerformanceFindings as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (releaseFindings = resolve)))
    ;(accountDailyRows as jest.Mock).mockClear()
    const pending = call({ actorId: fixture.actorId, days: 30, limit: 30, report: true, accountId: 'acc_li' })
    await new Promise((r) => setImmediate(r))
    // The report has not answered, and the history is already being read.
    expect(workspaceEngagementHistory).toHaveBeenCalledTimes(1)
    releaseReport(report())
    await new Promise((r) => setImmediate(r))
    // The findings have not answered, and the account's own rows are already being read.
    expect(accountDailyRows).toHaveBeenCalledTimes(1)
    releaseFindings({ timezone: 'UTC' })
    expect((await pending).status).toBe(200)
  })

  // #2892: the rollup is per platform; with another account on it, the
  // account's own rows replace the platform's, and its own change totals.
  it('answers an account sharing its platform with its own daily rows', async () => {
    build.mockResolvedValueOnce(report())
    ;(workspaceEngagementHistory as jest.Mock).mockResolvedValueOnce(structuredClone(history))
    ;(accountDailyRows as jest.Mock).mockResolvedValueOnce({
      rows: [{ date: '2026-10-22', platform: 'linkedin', likes: 1 }],
      changeTotals: { linkedin: { likes: 1 } },
    })
    const body = (await (await call({ actorId: fixture.actorId, days: 30, limit: 30, report: true, accountId: 'acc_li' })).json()) as Doc & { daily: Doc }
    expect((accountDailyRows as jest.Mock).mock.calls.at(-1)!.slice(0, 2)).toEqual([fixture.workspaceId, { id: 'acc_li', platform: 'linkedin' }])
    expect(body.daily.rows).toEqual([{ date: '2026-10-22', platform: 'linkedin', likes: 1 }])
    expect(body.daily.changeTotals).toEqual({ linkedin: { likes: 1 } })
  })

  it("never falls back to the platform's rows when the account's own cannot be read", async () => {
    build.mockResolvedValueOnce(report())
    ;(workspaceEngagementHistory as jest.Mock).mockResolvedValueOnce(structuredClone(history))
    ;(accountDailyRows as jest.Mock).mockRejectedValueOnce(new Error('firestore down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const res = await call({ actorId: fixture.actorId, days: 30, limit: 30, report: true, accountId: 'acc_li' })
    const body = (await res.json()) as Doc & { daily: Doc }
    expect(res.status).toBe(200)
    expect(body.daily.rows).toEqual([])
    expect(body.daily.message).toEqual(expect.stringContaining('could not be read'))
    warn.mockRestore()
  })

  // 2026-11-06: an AI read the daily table's sum of daily growth, also called
  // `platformTotals`, as a second lifetime total that disagreed with the first.
  it('names the daily growth totals apart from platformTotals and says what the numbers cover', async () => {
    build.mockResolvedValueOnce(report())
    ;(workspaceEngagementHistory as jest.Mock).mockResolvedValueOnce(structuredClone(history))
    const body = (await (await call({ actorId: fixture.actorId, days: 30, limit: 30, report: true })).json()) as Doc & {
      daily: Doc
      coverage: Doc
    }
    expect(body.daily.platformTotals).toBeUndefined()
    expect(body.daily.changeTotals).toEqual({ linkedin: { likes: 3 } })
    expect(body.coverage).toEqual(
      expect.objectContaining({ scope: 'published_through_antwork', note: expect.stringContaining('published through Antwork') }),
    )
    expect(Array.isArray(body.coverage.platforms)).toBe(true)
  })
})

// get_performance's default since 2026-11-13 (#2871): the long tables ran to
// 155k characters for 30 days (303k for 90), past one Claude Code tool result.
describe('performance-table with format: series', () => {
  const PLATFORMS = ['facebook', 'instagram', 'linkedin', 'threads', 'tiktok', 'x', 'youtube']
  const METRICS = ['likes', 'comments', 'shares', 'impressions', 'reach', 'saves', 'clicks', 'linkClicks']
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 9, 23 - (n - 1) + i)).toISOString().slice(0, 10))

  // A heavy workspace: 7 platforms each reporting 8 counters every day (daily
  // growth: two-digit counts, four-digit impressions), 14 accounts with a
  // five-digit follower count every day, 30 posts of 3,000 characters with
  // every metric measured, and findings the size of a real 90-day answer's.
  const heavy = (n: number) => {
    const dates = days(n)
    const rows = dates.flatMap((date, d) => [
      ...PLATFORMS.map((platform, p) => ({
        date, platform, reachBasis: 'impressions', degraded: null, awaitingPermission: null, bookmarks: null,
        profileVisits: null, follows: null, watchTimeSeconds: null,
        ...Object.fromEntries(METRICS.map((m, k) => [m, (d * 7 + p * 13 + k) % 97])),
        impressions: 1000 + ((d * 37 + p * 11) % 8999),
        reach: 500 + ((d * 29 + p * 7) % 4999),
      })),
      { date, platform: 'all', ...Object.fromEntries(METRICS.map((m, k) => [m, 70000 + d + k])) },
    ])
    const accounts = Array.from({ length: 14 }, (_, i) => ({ id: `acc_${i}`, platform: PLATFORMS[i % 7], isActive: true }))
    const followerRows = dates.flatMap((date, d) =>
      accounts.map((a, i) => ({ date, accountId: a.id, accountName: `Account number ${i}`, platform: a.platform, followers: 25000 + d * 3 + i, dailyChange: 3, approximate: null, unavailableReason: null })),
    )
    const measured = (value: number) => ({ state: 'measured', value })
    const report = {
      workspaceId: fixture.workspaceId,
      window: { from: `${dates[0]}T00:00:00.000Z`, to: '2026-10-23T15:00:00.000Z' },
      accounts,
      platforms: PLATFORMS.map((platform) => ({ platform, postCount: 30, reachBasis: 'impressions', totals: Object.fromEntries(METRICS.map((m) => [m, 123456])) })),
      rows: Array.from({ length: 30 }, (_, i) => ({
        postId: `post_${String(i).padStart(16, '0')}`, platform: PLATFORMS[i % 7], accountId: accounts[i % 14].id,
        text: 'A long LinkedIn post. '.repeat(140), publishedAt: '2026-10-01T09:00:00.000Z', goal: 'Educate',
        metrics: { ...Object.fromEntries(METRICS.map((m, k) => [m, measured(1000 + i * 7 + k)])), impressions: { state: 'measured', value: 54321, basis: 'impressions' } },
        engagement: 3456, rate: 0.064, degraded: [],
      })),
      rowCount: 30,
      degradedRows: 0,
    }
    const history = {
      schema: { fields: [] }, rows, rowCount: rows.length, workspaceId: fixture.workspaceId, days: n,
      startDate: dates[0], endDate: dates[dates.length - 1], platforms: PLATFORMS,
      platformTotals: Object.fromEntries(PLATFORMS.map((p) => [p, { likes: 1 }])), rangeTotals: { likes: 1 },
      followers: { schema: { fields: [] }, rows: followerRows, rowCount: followerRows.length },
    }
    return { report, history }
  }

  const ask = async (n: number, format: string) => {
    const { report, history } = heavy(n)
    build.mockResolvedValueOnce(report)
    ;(workspaceEngagementHistory as jest.Mock).mockResolvedValueOnce(history)
    ;(buildPerformanceFindings as jest.Mock).mockResolvedValueOnce({ timezone: 'UTC', digest: { lines: ['x'.repeat(18000)] } })
    const res = await call({ actorId: fixture.actorId, days: n, limit: 30, report: true, format })
    expect(res.status).toBe(200)
    return (await res.json()) as Doc & { daily: Doc & { series: Record<string, Record<string, unknown[]>>; dates: string[] }; followers: Doc & { dates: string[]; accounts: Doc[] }; rows: Doc[] }
  }

  it('answers daily and followers as columns aligned with dates', async () => {
    const body = await ask(30, 'series')
    expect(body.format).toBe('series')
    expect(body.daily.interval).toBe('day')
    expect(body.daily.rows).toBeUndefined()
    expect(body.daily.dates).toHaveLength(30)
    expect(body.daily.series.linkedin.likes).toHaveLength(30)
    expect(body.daily.changeTotals).toBeDefined()
    expect(body.followers.dates).toHaveLength(30)
    expect(body.followers.accounts).toHaveLength(14)
    expect(body.schema).toBeUndefined()
    expect(body.rows[0].textTruncated).toBe(true)
  })

  it('keeps a heavy 90-day answer inside one Claude Code tool result', async () => {
    const body = await ask(90, 'series')
    expect(body.daily.interval).toBe('week')
    expect(body.daily.dates.length).toBeLessThanOrEqual(14)
    const series = JSON.stringify(body).length
    const rows = JSON.stringify(await ask(90, 'rows')).length
    expect(series).toBeLessThan(TOOL_RESULT_CHAR_BUDGET)
    // The long tables, for comparison: what the default used to be.
    expect(rows).toBeGreaterThan(TOOL_RESULT_CHAR_BUDGET * 4)
  })

  it('refuses an unknown format', async () => {
    expect((await call({ actorId: fixture.actorId, days: 7, limit: 5, report: true, format: 'csv' })).status).toBe(400)
  })
})

describe('performance-table with format: table (dashboards and sheets, 2026-11)', () => {
  beforeEach(() => {
    ;(workspaceEngagementHistory as jest.Mock).mockClear()
    ;(buildPerformanceFindings as jest.Mock).mockClear()
  })
  const report = {
    window: { from: '2026-10-17T00:00:00.000Z', to: '2026-10-23T15:00:00.000Z' },
    accounts: [
      { id: 'acc_ig', platform: 'instagram', name: 'Bakery', handle: 'bakery', isActive: true, postCount: 2 },
      { id: 'acc_x', platform: 'x', name: '', handle: 'bakery_x', isActive: true, postCount: 0 },
    ],
    platforms: [],
    rows: [
      {
        postId: 'p1', platform: 'instagram', text: 'Croissants', publishedAt: '2026-10-20T08:00:00.000Z', accountId: 'acc_ig',
        url: 'https://www.instagram.com/p/abc/',
        metrics: {
          likes: { state: 'measured', value: 40 }, comments: { state: 'measured', value: 0 },
          shares: { state: 'measured', value: 2 }, impressions: { state: 'measured', value: 900, basis: 'views' },
          reach: { state: 'measured', value: 700 }, saves: { state: 'measured', value: 5 },
          clicks: { state: 'unsupported' },
        },
        engagement: 42, rate: null, degraded: [],
      },
      { postId: 'p2', platform: 'instagram', text: 'Bread', publishedAt: '2026-10-18T08:00:00.000Z', accountId: 'acc_ig', metrics: {}, engagement: null, rate: null, degraded: [] },
    ],
    rowCount: 2,
    degradedRows: 0,
  }
  const followers = {
    schema: { fields: [] },
    rows: [
      { date: '2026-10-17', accountId: 'acc_ig', accountName: 'Bakery', platform: 'instagram', followers: 1000 },
      { date: '2026-10-20', accountId: 'acc_ig', accountName: 'Bakery', platform: 'instagram', followers: null },
      { date: '2026-10-23', accountId: 'acc_ig', accountName: 'Bakery', platform: 'instagram', followers: 1030 },
      { date: '2026-10-23', accountId: 'acc_x', accountName: 'bakery_x', platform: 'x', followers: 80 },
    ],
    rowCount: 4,
  }

  it('answers flat rows and followers per account, from the report and the follower table only', async () => {
    build.mockResolvedValueOnce(structuredClone(report))
    ;(workspaceFollowerHistory as jest.Mock).mockResolvedValueOnce(structuredClone(followers))
    const res = await call({ actorId: fixture.actorId, days: 7, limit: 1, format: 'table' })
    const body = (await res.json()) as Doc & { rows: Doc[]; followers: Doc[] }
    expect(res.status).toBe(200)
    expect(build.mock.calls.at(-1)![1].compare).toBeUndefined()
    expect(workspaceFollowerHistory).toHaveBeenCalledWith(fixture.workspaceId, { days: 7 })
    expect(workspaceEngagementHistory).not.toHaveBeenCalled()
    expect(buildPerformanceFindings).not.toHaveBeenCalled()
    expect(body).toMatchObject({ format: 'table', rowCount: 1, window: report.window })
    expect(body.columns).toEqual(['postId', 'account', 'platform', 'publishedAt', 'url', 'likes', 'comments', 'shares', 'impressions', 'reach', 'saves', 'clicks'])
    // `limit` rows; a measured 0 stays 0, an unsupported counter is null.
    expect(body.rows).toEqual([{
      postId: 'p1', account: 'Bakery', platform: 'instagram', publishedAt: '2026-10-20T08:00:00.000Z',
      url: 'https://www.instagram.com/p/abc/', likes: 40, comments: 0, shares: 2, impressions: 900, reach: 700, saves: 5, clicks: null,
    }])
    expect(body.followers).toEqual([
      { accountId: 'acc_ig', account: 'Bakery', platform: 'instagram', followers: 1030, change: 30, from: '2026-10-17', to: '2026-10-23' },
      { accountId: 'acc_x', account: 'bakery_x', platform: 'x', followers: 80, change: null, from: '2026-10-23', to: '2026-10-23' },
    ])
    expect(body.findings).toBeUndefined()
  })

  it('narrows followers to the platform asked for, and says so when no post is measured', async () => {
    build.mockResolvedValueOnce({ ...structuredClone(report), rows: [], rowCount: 0 })
    ;(workspaceFollowerHistory as jest.Mock).mockResolvedValueOnce(structuredClone(followers))
    const body = (await (await call({ actorId: fixture.actorId, days: 7, limit: 30, format: 'table', platform: 'x' })).json()) as Doc & {
      followers: Doc[]
    }
    expect(body.rows).toEqual([])
    expect(body.message).toBe('No published posts with metrics in this period.')
    expect(body.followers.map((f) => f.accountId)).toEqual(['acc_x'])
  })

  it('refuses another format', async () => {
    expect((await call({ actorId: fixture.actorId, days: 7, limit: 30, format: 'csv' })).status).toBe(400)
  })
})

describe('performanceCoverage', () => {
  const { performanceCoverage } = jest.requireActual('@/lib/metrics/performance-table') as typeof import('@/lib/metrics/performance-table')
  const row = (platform: string, impressions: Doc) => ({ platform, metrics: { impressions } })

  it('counts posts and the ones whose impressions are not measured yet, never as zero', () => {
    const coverage = performanceCoverage({
      window: { from: '2026-10-08T00:00:00.000Z', to: '2026-11-06T23:59:59.999Z' },
      rows: [
        row('tiktok', { state: 'measured', value: 100 }),
        row('tiktok', { state: 'measured', value: 0 }),
        row('tiktok', { state: 'never_fetched', value: null }),
        row('tiktok', { state: 'unreadable', value: 40 }),
        row('facebook', { state: 'unsupported', value: null }),
      ],
    } as never)
    expect(coverage.from).toBe('2026-10-08T00:00:00.000Z')
    expect(coverage.platforms).toEqual([
      { platform: 'tiktok', posts: 4, impressionsMeasured: 2, impressionsNotMeasured: 2 },
      { platform: 'facebook', posts: 1, impressionsMeasured: 0, impressionsNotMeasured: 0 },
    ])
  })
})
