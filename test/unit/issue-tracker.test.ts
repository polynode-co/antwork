/**
 * MCP `report_issue` into the private tracker (`src/lib/issue-tracker/`):
 * filing a report as an issue or a comment on its duplicate, the daily
 * limits, the untrusted report text, and the sweep that tells reporters a fix
 * is released. GitHub is a mocked `fetch` and the store an in-memory fake:
 * nothing is created and nothing is sent.
 */
import { neutralize, fencedBlock, inlineValue } from '@/lib/issue-tracker/untrusted'
import {
  fileReport,
  findDuplicate,
  isClearDefect,
  issueBody,
  issueTitle,
  type ReportForTracker,
} from '@/lib/issue-tracker/file-report'
import { notifyFixedReports, linkedPullNumbers } from '@/lib/issue-tracker/fixed-reports'
import { checkQuota, GLOBAL_DAILY_FILINGS, USER_DAILY_FILINGS, type ReportStore, type FiledReport, type FixOutcome } from '@/lib/issue-tracker/store'
import { compareReleaseTags, trackerConfig, type TrackerConfig } from '@/lib/issue-tracker/github'
import { captureServer } from '@/lib/server-analytics'
import { reportServerError } from '@/lib/server-error-reporting'

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => { throw new Error('no Firestore in tests') } }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

const capture = captureServer as jest.Mock
const reported = reportServerError as jest.Mock

const CONFIG: TrackerConfig = { token: 't', trackerRepo: 'polynode-co/antwork.io', codeRepo: 'polynode-co/antwork' }
const NOW = Date.parse('2026-12-07T12:00:00Z')

type Call = { method: string; path: string; body?: Record<string, unknown> }
let calls: Call[] = []
let routes: Array<[RegExp, string, (call: Call) => { status?: number; json: unknown }]> = []

function on(method: string, path: RegExp, answer: (call: Call) => { status?: number; json: unknown }) {
  routes.push([path, method, answer])
}

beforeEach(() => {
  calls = []
  routes = []
  capture.mockClear()
  reported.mockClear()
  global.fetch = jest.fn(async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace('https://api.github.com', '')
    const call: Call = { method: init?.method ?? 'GET', path, body: init?.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    const route = routes.find(([re, m]) => m === call.method && re.test(path))
    if (!route) return new Response('{}', { status: 599 })
    const { status = 200, json } = route[2](call)
    return new Response(JSON.stringify(json), { status })
  }) as unknown as typeof fetch
})

function fakeStore(overrides: Partial<ReportStore> = {}) {
  const saved: FiledReport[] = []
  const resolved: Array<{ references: string[]; outcome: FixOutcome }> = []
  const store: ReportStore = {
    reserve: jest.fn(async () => 'ok' as const),
    save: jest.fn(async (r: FiledReport) => void saved.push(r)),
    countForIssue: jest.fn(async () => saved.length),
    pendingFixes: jest.fn(async () => []),
    resolve: jest.fn(async (references: string[], outcome: FixOutcome) => void resolved.push({ references, outcome })),
    ...overrides,
  }
  return { store, saved, resolved }
}

const REPORT: ReportForTracker = {
  reference: 'r_abc',
  userId: 'uid_1',
  whatHappened: 'publish_post said the post was published, but it is not on Instagram at all',
  expected: 'The post visible on Instagram',
  groupKey: 'publish_post:platform_error',
  clientName: 'Claude',
  workspaceId: 'ws_1',
  postId: 'p_1',
  trail: [{ tool: 'publish_post', at: '2026-12-07T11:59:00Z', ok: false, code: 'platform_error', message: 'Instagram said no' }],
}

describe('untrusted report text', () => {
  it('pings nobody and references no issue', () => {
    const out = neutralize('cc @iker and @polynode-co/team, see #12 and owner/repo#3')
    expect(out).not.toMatch(/@[a-z]/i)
    expect(out).not.toMatch(/#\d/)
  })

  it('loads no image and renders no HTML', () => {
    const out = neutralize('![pixel](https://evil.example/p.png) <img src=x> <a href=y>z</a>')
    expect(out).not.toContain('![')
    expect(out).not.toMatch(/<[a-z]/i)
  })

  it('cannot close its fence early', () => {
    const block = fencedBlock('before\n````\nafter', 100)
    const fence = block.split('\n')[0].replace('text', '')
    expect(fence.length).toBeGreaterThan(4)
    expect(block.endsWith(`\n${fence}`)).toBe(true)
    expect(block.split('\n').filter((l) => l === fence)).toHaveLength(1)
  })

  it('is capped in length and drops control characters', () => {
    const block = fencedBlock(`${'a'.repeat(5000)}\u0007‮`, 2000)
    expect(block.length).toBeLessThan(2100)
    expect(block).not.toMatch(/[\u0007‮]/)
  })

  it('shows an inline value without Markdown', () => {
    expect(inlineValue('Claude [x](http://y) `z` @me')).toBe('`Claude x(http://y) z me`')
    expect(inlineValue(null)).toBe('—')
  })
})

describe('the issue', () => {
  it('has a title built only from the tool and error code', () => {
    expect(issueTitle('publish_post:platform_error')).toBe('AI report: publish_post · platform_error')
    const body = issueBody(REPORT, NOW)
    expect(body).toContain('<!-- antwork-report-key: publish_post:platform_error -->')
    expect(body).toContain('`uid_1`')
    expect(body).toContain('`ws_1`')
    expect(body).toContain('2026-12-07T12:00:00.000Z')
    expect(body).not.toContain('args')
  })

  it('is a task only when the report says what was done, what happened and what was expected', () => {
    expect(isClearDefect(REPORT)).toBe(true)
    expect(isClearDefect({ ...REPORT, expected: '' })).toBe(false)
    expect(isClearDefect({ ...REPORT, whatHappened: 'broken' })).toBe(false)
    expect(isClearDefect({ ...REPORT, groupKey: 'general:no_error' })).toBe(false)
  })

  it('matches an open duplicate by its key or title, never for an unlocated report', () => {
    const open = [
      { number: 7, title: 'something else', body: '<!-- antwork-report-key: publish_post:platform_error -->', state: 'open' as const, html_url: 'u7' },
      { number: 8, title: 'AI report: get_post · not_found', body: '', state: 'open' as const, html_url: 'u8' },
      { number: 9, title: issueTitle('general:no_error'), body: '<!-- antwork-report-key: general:no_error -->', state: 'open' as const, html_url: 'u9' },
    ]
    expect(findDuplicate(open, 'publish_post:platform_error')?.number).toBe(7)
    expect(findDuplicate(open, 'get_post:not_found')?.number).toBe(8)
    expect(findDuplicate(open, 'general:no_error')).toBeNull()
  })
})

describe('fileReport', () => {
  it('does nothing without the tracker token', async () => {
    const { store } = fakeStore()
    expect(trackerConfig({})).toBeNull()
    expect(await fileReport(REPORT, { config: null, store })).toEqual({ filed: false, reason: 'unconfigured' })
    expect(global.fetch).not.toHaveBeenCalled()
    expect(store.reserve).not.toHaveBeenCalled()
  })

  it('never files into the public code repository', () => {
    expect(trackerConfig({ ANTWORK_TRACKER_GITHUB_TOKEN: 't', ANTWORK_TRACKER_REPO: 'polynode-co/antwork' })).toBeNull()
    expect(trackerConfig({ ANTWORK_TRACKER_GITHUB_TOKEN: 't' })?.trackerRepo).toBe('polynode-co/antwork.io')
  })

  it('opens a new issue with its labels and remembers the reporter', async () => {
    const { store, saved } = fakeStore()
    on('GET', /\/issues\?state=open&labels=from-ai-report/, () => ({ json: [] }))
    on('POST', /\/repos\/polynode-co\/antwork\.io\/issues$/, () => ({ status: 201, json: { number: 42, html_url: 'https://github.com/polynode-co/antwork.io/issues/42' } }))
    const out = await fileReport(REPORT, { config: CONFIG, store, now: NOW })
    expect(out).toMatchObject({ filed: true, issueNumber: 42, duplicate: false })
    const created = calls.find((c) => c.method === 'POST')!
    expect(created.body).toMatchObject({ title: 'AI report: publish_post · platform_error', labels: ['from-ai-report', 'task'] })
    expect(String(created.body!.title)).not.toContain('Instagram')
    expect(saved).toEqual([expect.objectContaining({ reference: 'r_abc', userId: 'uid_1', issueNumber: 42 })])
  })

  it('labels a vague report needs-triage', async () => {
    const { store } = fakeStore()
    on('GET', /\/issues\?state=open/, () => ({ json: [] }))
    on('POST', /\/issues$/, () => ({ status: 201, json: { number: 43, html_url: 'u' } }))
    await fileReport({ ...REPORT, expected: '', whatHappened: 'it broke' }, { config: CONFIG, store, now: NOW })
    expect(calls.find((c) => c.method === 'POST')!.body!.labels).toEqual(['from-ai-report', 'needs-triage'])
  })

  it('comments on the open duplicate with the count instead of opening another', async () => {
    const { store } = fakeStore({ countForIssue: jest.fn(async () => 2) })
    on('GET', /\/issues\?state=open/, () => ({
      json: [{ number: 7, title: 'x', body: '<!-- antwork-report-key: publish_post:platform_error -->', state: 'open', html_url: 'u7' }],
    }))
    on('POST', /\/issues\/7\/comments$/, () => ({ status: 201, json: { id: 1 } }))
    const out = await fileReport({ ...REPORT, userId: 'uid_2', reference: 'r_def' }, { config: CONFIG, store, now: NOW })
    expect(out).toMatchObject({ filed: true, issueNumber: 7, duplicate: true, reports: 3 })
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/repos/polynode-co/antwork.io/issues/7/comments'])
    const comment = String(calls.find((c) => c.method === 'POST')!.body!.body)
    expect(comment).toContain('**Another report** (3 so far)')
    expect(comment).toContain('`uid_2`')
  })

  it.each(['user_limit', 'global_limit'] as const)('stops at the %s without calling GitHub', async (limit) => {
    const { store } = fakeStore({ reserve: jest.fn(async () => limit) })
    expect(await fileReport(REPORT, { config: CONFIG, store, now: NOW })).toEqual({ filed: false, reason: limit })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('falls back to unfiled when GitHub refuses, and reports a refusal as ours to fix', async () => {
    const { store, saved } = fakeStore()
    on('GET', /\/issues\?state=open/, () => ({ status: 401, json: {} }))
    expect(await fileReport(REPORT, { config: CONFIG, store, now: NOW })).toEqual({ filed: false, reason: 'github_failed' })
    expect(saved).toEqual([])
    expect(reported).toHaveBeenCalledWith(expect.anything(), 'issue_reports.github_refused', expect.objectContaining({ status: 401 }))
  })

  it('does not file an exception for GitHub being down', async () => {
    const { store } = fakeStore()
    on('GET', /\/issues\?state=open/, () => ({ status: 503, json: {} }))
    expect(await fileReport(REPORT, { config: CONFIG, store, now: NOW })).toMatchObject({ filed: false })
    expect(reported).not.toHaveBeenCalled()
  })
})

describe('daily limits', () => {
  it('allows five per user and fifty overall', () => {
    expect(USER_DAILY_FILINGS).toBe(5)
    expect(GLOBAL_DAILY_FILINGS).toBe(50)
    expect(checkQuota(undefined, 'u')).toBe('ok')
    expect(checkQuota({ total: 4, users: { u: 4 } }, 'u')).toBe('ok')
    expect(checkQuota({ total: 5, users: { u: 5 } }, 'u')).toBe('user_limit')
    expect(checkQuota({ total: 50, users: { other: 5 } }, 'u')).toBe('global_limit')
  })
})

describe('notifyFixedReports', () => {
  const pending = [
    { reference: 'r1', userId: 'alice', issueNumber: 42, reportedAt: Date.parse('2026-12-01T10:00:00Z') },
    { reference: 'r2', userId: 'alice', issueNumber: 42, reportedAt: Date.parse('2026-12-02T10:00:00Z') },
    { reference: 'r3', userId: 'bob', issueNumber: 42, reportedAt: Date.parse('2026-12-03T10:00:00Z') },
  ]

  function closedFixed(compareStatus: string) {
    on('GET', /\/antwork\.io\/issues\/42$/, () => ({
      json: { number: 42, state: 'closed', state_reason: 'completed', closed_at: '2026-12-06T10:00:00Z', html_url: 'u', title: 't', body: '' },
    }))
    on('GET', /\/issues\/42\/timeline/, () => ({ json: [] }))
    on('GET', /\/issues\/42\/comments/, () => ({ json: [{ body: 'Merged in https://github.com/polynode-co/antwork/pull/120' }] }))
    on('GET', /\/repos\/polynode-co\/antwork\/pulls\/120$/, () => ({
      json: { number: 120, merged_at: '2026-12-06T09:00:00Z', merge_commit_sha: 'abc123' },
    }))
    on('GET', /\/git\/matching-refs\/tags\/prd-/, () => ({
      json: [{ ref: 'refs/tags/prd-2026-12-06' }, { ref: 'refs/tags/prd-2026-12-07.2' }, { ref: 'refs/tags/prd-2026-12-07' }],
    }))
    on('GET', /\/compare\//, () => ({ json: { status: compareStatus } }))
  }

  it('emails each reporter once when the closing pull request is released', async () => {
    const { store, resolved } = fakeStore({ pendingFixes: jest.fn(async () => pending) })
    closedFixed('ahead')
    const out = await notifyFixedReports({ config: CONFIG, store, now: NOW })
    expect(out).toMatchObject({ notified: 2, issuesChecked: 1 })
    expect(calls.find((c) => c.path.includes('/compare/'))!.path).toBe('/repos/polynode-co/antwork/compare/abc123...prd-2026-12-07.2')
    expect(resolved).toEqual([{ references: ['r1', 'r2', 'r3'], outcome: 'fixed_notified' }])
    expect(capture).toHaveBeenCalledTimes(2)
    expect(capture).toHaveBeenCalledWith('alice', 'issue_report_fixed', expect.objectContaining({
      reference: 'AW-42',
      reports: 2,
      reported_on_en: 'December 1',
      reported_on_es: '1 de diciembre',
    }))
    expect(capture).toHaveBeenCalledWith('bob', 'issue_report_fixed', expect.objectContaining({ reports: 1 }))
  })

  it('waits while the fix is merged but not released', async () => {
    const { store, resolved } = fakeStore({ pendingFixes: jest.fn(async () => pending) })
    closedFixed('behind')
    expect(await notifyFixedReports({ config: CONFIG, store, now: NOW })).toMatchObject({ notified: 0, waiting: 3 })
    expect(resolved).toEqual([])
    expect(capture).not.toHaveBeenCalled()
  })

  it('waits while the issue is open', async () => {
    const { store, resolved } = fakeStore({ pendingFixes: jest.fn(async () => pending) })
    on('GET', /\/antwork\.io\/issues\/42$/, () => ({ json: { number: 42, state: 'open', html_url: 'u', title: 't', body: '' } }))
    expect(await notifyFixedReports({ config: CONFIG, store, now: NOW })).toMatchObject({ waiting: 3 })
    expect(resolved).toEqual([])
  })

  it('resolves without an email an issue closed as not planned', async () => {
    const { store, resolved } = fakeStore({ pendingFixes: jest.fn(async () => pending) })
    on('GET', /\/antwork\.io\/issues\/42$/, () => ({
      json: { number: 42, state: 'closed', state_reason: 'not_planned', html_url: 'u', title: 't', body: '' },
    }))
    await notifyFixedReports({ config: CONFIG, store, now: NOW })
    expect(resolved).toEqual([{ references: ['r1', 'r2', 'r3'], outcome: 'closed_not_fixed' }])
    expect(capture).not.toHaveBeenCalled()
  })

  it('finds the closing pull request in the timeline too', async () => {
    const { store } = fakeStore({ pendingFixes: jest.fn(async () => pending.slice(0, 1)) })
    closedFixed('identical')
    routes = routes.filter(([re]) => !String(re).includes('comments') && !String(re).includes('timeline'))
    on('GET', /\/issues\/42\/comments/, () => ({ json: [] }))
    on('GET', /\/issues\/42\/timeline/, () => ({
      json: [{ event: 'cross-referenced', source: { issue: { number: 120, pull_request: {}, repository: { full_name: 'polynode-co/antwork' } } } }],
    }))
    expect(await notifyFixedReports({ config: CONFIG, store, now: NOW })).toMatchObject({ notified: 1 })
  })

  it('does nothing without the tracker token', async () => {
    const { store } = fakeStore()
    expect(await notifyFixedReports({ config: null, store })).toMatchObject({ skipped: 'unconfigured' })
    expect(store.pendingFixes).not.toHaveBeenCalled()
  })

  it('reads pull request links and release tags correctly', () => {
    expect(linkedPullNumbers('see https://github.com/polynode-co/antwork/pull/12 and https://github.com/polynode-co/antwork.io/pull/9', 'polynode-co/antwork')).toEqual([12])
    expect(['prd-2026-12-07.2', 'prd-2026-12-07.10', 'prd-2026-12-07'].sort(compareReleaseTags)[0]).toBe('prd-2026-12-07.10')
  })
})
