/**
 * The connect-sweep cron route: Cloud Scheduler only, a countable outcome on
 * every run, and a real failure reported under one stable scope.
 */

const verify = jest.fn()
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: () => verify() }))

const sweep = jest.fn()
jest.mock('@/lib/socials/connect-attempts', () => ({ sweepAbandonedConnectAttempts: () => sweep() }))

const countDrafts = jest.fn()
jest.mock('@/lib/emails/waiting-drafts', () => ({ sweepWaitingDrafts: () => countDrafts() }))

const deleteYouTube = jest.fn()
jest.mock('@/lib/youtube-data/sweep', () => ({ sweepYouTubeDeletions: () => deleteYouTube() }))

const logInfo = jest.fn()
jest.mock('@/lib/log', () => ({ log: { info: (...a: unknown[]) => logInfo(...a) } }))

const reportServerError = jest.fn(async () => {})
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: (...a: unknown[]) => reportServerError(...(a as [])),
}))

import { GET } from '@/app/api/cron/connect-sweep/route'

describe('connect-sweep cron', () => {
  beforeEach(() => {
    verify.mockReset()
    sweep.mockReset()
    countDrafts.mockReset().mockResolvedValue({ quiet: 0, withDrafts: 0 })
    deleteYouTube.mockReset().mockResolvedValue({})
    logInfo.mockReset()
    reportServerError.mockClear()
  })

  it('runs the YouTube deletions, and a run that cannot start is reported without stopping the sweep', async () => {
    verify.mockResolvedValue(true)
    const error = new Error('query failed')
    deleteYouTube.mockRejectedValue(error)
    sweep.mockResolvedValue({ attemptsSwept: 0, batchFull: false })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(sweep).toHaveBeenCalled()
    expect(reportServerError).toHaveBeenCalledWith(error, 'cron.youtube_deletion')
  })

  it('refuses anything but Cloud Scheduler', async () => {
    verify.mockResolvedValue(false)
    const res = await GET()
    expect(res.status).toBe(401)
    expect(sweep).not.toHaveBeenCalled()
  })

  it('logs the run outcome without the job-health field names', async () => {
    verify.mockResolvedValue(true)
    sweep.mockResolvedValue({ attemptsSwept: 3, batchFull: false })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(logInfo).toHaveBeenCalledWith('cron run completed', {
      event: 'cron_run_completed',
      job: 'connect_sweep',
      attempts_swept: 3,
      batch_full: false,
    })
    for (const [, fields] of logInfo.mock.calls) {
      for (const name of ['attempted', 'updated', 'failed', 'failure_rate_pct']) {
        expect(fields).not.toHaveProperty(name)
      }
    }
  })

  it('a failed drafts count is reported on its own and the sweep still runs', async () => {
    verify.mockResolvedValue(true)
    const error = new Error('count failed')
    countDrafts.mockRejectedValue(error)
    sweep.mockResolvedValue({ attemptsSwept: 0, batchFull: false })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(sweep).toHaveBeenCalled()
    expect(reportServerError).toHaveBeenCalledWith(error, 'cron.waiting_drafts')
  })

  it('reports a failed sweep under a stable scope', async () => {
    verify.mockResolvedValue(true)
    const error = new Error('firestore down')
    sweep.mockRejectedValue(error)
    const res = await GET()
    expect(res.status).toBe(500)
    expect(reportServerError).toHaveBeenCalledWith(error, 'cron.connect_sweep')
  })
})
