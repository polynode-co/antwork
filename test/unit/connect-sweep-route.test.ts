/**
 * The connect-sweep cron route: Cloud Scheduler only, a countable outcome on
 * every run, and a real failure reported under one stable scope.
 */

const verify = jest.fn()
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: () => verify() }))

const sweep = jest.fn()
jest.mock('@/lib/socials/connect-attempts', () => ({ sweepAbandonedConnectAttempts: () => sweep() }))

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
    logInfo.mockReset()
    reportServerError.mockClear()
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
    const fields = logInfo.mock.calls[0][1] as Record<string, unknown>
    for (const name of ['attempted', 'updated', 'failed', 'failure_rate_pct']) {
      expect(fields).not.toHaveProperty(name)
    }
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
