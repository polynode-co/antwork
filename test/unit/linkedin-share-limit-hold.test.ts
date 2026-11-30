/**
 * LinkedIn's daily share limit (#3628): the first
 * refusal holds the post and the hourly cron sends it again once, 24 hours
 * later; a second refusal of the same post is final. While held, every surface
 * says when it goes out and why, and rescheduling or deleting it cancels the
 * held send.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const verify = jest.fn()
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: () => verify() }))
const requeue = jest.fn()
jest.mock('@/lib/posts/retry-post', () => ({ requeueFailedPost: (...a: unknown[]) => requeue(...a) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => {}) }))
const emit = jest.fn(async () => {})
jest.mock('@/lib/webhooks/emit', () => ({ emitPostEvent: (...a: unknown[]) => emit(...(a as [])) }))
jest.mock('@/lib/posts/deferred-tasks', () => ({ mintDueDeferredTasks: jest.fn(async () => ({ minted: 0 })) }))
jest.mock('@/lib/routines/routines', () => ({ markMissedRoutineRuns: jest.fn(async () => ({ checked: 0, missed: 0 })) }))
jest.mock('@/lib/posts/recurrence/run', () => ({ runRecurrences: jest.fn(async () => ({ repeatPosts: 0, evergreenPosts: 0 })) }))

let docs: { id: string; data: () => Record<string, unknown>; ref: { update: jest.Mock } }[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const q = { where: () => q, orderBy: () => q, limit: () => q, get: async () => ({ size: docs.length, docs }) }
      return q
    },
  }),
}))

import { Timestamp } from 'firebase-admin/firestore'
import { GET } from '@/app/api/cron/retry-our-side-failures/route'
import { parsePlatformError } from '@/lib/platforms/common/error-parser'
import {
  LINKEDIN_SHARE_LIMIT_HOLD_MS,
  linkedInShareLimitStep,
  ourSideRetryAfter,
  waitingFor,
  waitingUntil,
  withinOurSideWindow,
} from '@/lib/posts/our-side-failure'
import { LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE, linkedInShareLimitWaitAdvice } from '@/lib/posts/linkedin-share-limit'
import { readPublishOutcome } from '@/lib/posts/publish-outcome'
import { serializePost } from '@/lib/api-v1/serialize'
import { firstPublishFailed } from '@/lib/emails/lifecycle/first-publish-failed'
import { renderLiquid, visibleText } from '../utils/liquid'

/** LinkedIn's exact answer, as the publisher throws it (prd 2026-11-25, #3309). */
const SHARE_LIMIT =
  'LinkedIn API error (429): UGC action was blocked because a share limit has been reached for unverified members'

const HOUR = 60 * 60 * 1000
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const ROUTE = read('src/app/api/posts/publish/[platform]/route.ts')

describe('the first share-limit refusal', () => {
  const parsed = parsePlatformError(new Error(SHARE_LIMIT), 'linkedin')

  it('holds the post for one send, 24 hours from the refusal', () => {
    expect(linkedInShareLimitStep('linkedin', parsed, undefined)).toBe('hold')
    const now = new Date('2026-11-30T09:14:00Z')
    expect(ourSideRetryAfter('linkedin_share_limit', now)?.toISOString()).toBe('2026-12-01T09:14:00.000Z')
    expect(LINKEDIN_SHARE_LIMIT_HOLD_MS).toBe(24 * HOUR)
  })

  it('says when it goes out, and why, with no em dash', () => {
    const advice = linkedInShareLimitWaitAdvice(new Date('2026-12-01T09:14:00Z'))
    expect(advice).toContain('2026-12-01 09:14 UTC')
    expect(advice).toContain('member without a verified profile')
    expect(advice).toContain('Your connection is fine')
    expect(advice).toContain('reschedule, edit or delete')
    expect(advice).not.toContain('—')
  })

  it('is written on the post by the publish route as a held, auto-retried failure', () => {
    expect(ROUTE).toContain('linkedInShareLimitStep(platform, parsed, post.ourSideFailure)')
    expect(ROUTE).toContain("isRecoverableOnOurSide(platform, parsed) || shareLimitStep === 'hold'")
    expect(ROUTE).toContain("shareLimitStep === 'hold' ? 'linkedin_share_limit'")
    expect(ROUTE).toContain('cleaned.actionableAdvice = linkedInShareLimitWaitAdvice(retryAfter)')
  })

  it('is not another error, nor another platform', () => {
    expect(linkedInShareLimitStep('linkedin', { errorMessage: 'LinkedIn API error (429): Too Many Requests' }, undefined)).toBeNull()
    expect(linkedInShareLimitStep('x', parsed, undefined)).toBeNull()
  })
})

describe('the held post on every surface', () => {
  const now = Date.now()
  const held = (over: Record<string, unknown> = {}) => ({
    status: 'failed',
    platform: 'linkedin',
    errorMessage: SHARE_LIMIT,
    platformStatus: {
      linkedin: { status: 'failed', statusCode: 429, errorMessage: SHARE_LIMIT, actionableAdvice: linkedInShareLimitWaitAdvice(new Date(now + 23 * HOUR)) },
    },
    ourSideFailure: {
      firstAt: Timestamp.fromMillis(now - HOUR),
      attempts: 0,
      kind: 'linkedin_share_limit',
      retryAfter: Timestamp.fromMillis(now + 23 * HOUR),
    },
    ...over,
  })

  it('reads as waiting, with its time and reason, in the toast and the API', () => {
    expect(waitingFor(held(), now)).toEqual({ until: new Date(now + 23 * HOUR), kind: 'linkedin_share_limit' })
    expect(readPublishOutcome(held(), new Date(now))).toEqual({
      state: 'waiting',
      until: new Date(now + 23 * HOUR),
      kind: 'linkedin_share_limit',
    })
    const error = serializePost('p1', held()).error
    expect(error?.waitingUntil).toBe(new Date(now + 23 * HOUR).toISOString())
    expect(error?.advice).toContain('sends this post again on its own, once')
  })

  it('stops reading as waiting past its window, when no send is coming', () => {
    const stale = held({
      ourSideFailure: {
        firstAt: Timestamp.fromMillis(now - 31 * HOUR),
        attempts: 1,
        kind: 'linkedin_share_limit',
        retryAfter: Timestamp.fromMillis(now - 7 * HOUR),
      },
    })
    expect(waitingUntil(stale, now)).toBeNull()
    expect(withinOurSideWindow('linkedin_share_limit', 0, 25 * HOUR)).toBe(true)
    expect(withinOurSideWindow('linkedin_share_limit', 0, 31 * HOUR)).toBe(false)
  })

  it('is not waiting once rescheduled', () => {
    expect(waitingUntil(held({ status: 'scheduled' }), now)).toBeNull()
  })

  it('names LinkedIn in the web app, with Reschedule kept', () => {
    const card = read('src/components/posts/details/failure-card.tsx')
    expect(card).toContain("waitingKind === 'linkedin_share_limit'")
    expect(card).toContain('shareLimit ? [reschedule, edit]')
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      expect(messages.posts.details.waitingShareLimit.body).toContain('{time}')
      expect(messages.posts.details.timelineWaitingShareLimit).toBeTruthy()
    }
  })
})

describe('the held send', () => {
  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data, ref: { update: jest.fn() } })
  const mark = (retryAfterMs: number) => ({
    firstAt: Timestamp.fromMillis(retryAfterMs - 24 * HOUR),
    attempts: 0,
    kind: 'linkedin_share_limit',
    retryAfter: Timestamp.fromMillis(retryAfterMs),
  })

  beforeEach(() => {
    verify.mockReset().mockResolvedValue(true)
    requeue.mockReset().mockResolvedValue({})
    emit.mockClear()
  })

  it('waits for its 24 hours, then goes out once, as Antwork\'s own retry', async () => {
    const now = Date.now()
    docs = [
      doc('early', { status: 'failed', platform: 'linkedin', workspaceId: 'w', ourSideFailure: mark(now + HOUR) }),
      doc('due', { status: 'failed', platform: 'linkedin', workspaceId: 'w', ourSideFailure: mark(now - 60 * 1000) }),
    ]
    expect(await (await GET()).json()).toMatchObject({ requeued: 1 })
    expect(requeue).toHaveBeenCalledTimes(1)
    expect(requeue.mock.calls[0][0].id).toBe('due')
    expect(requeue.mock.calls[0][3]).toBe('internal_retry')
    // The mark stays through the send, so a second refusal is final.
    expect(docs[1].ref.update).toHaveBeenCalledWith({ 'ourSideFailure.attempts': 1 })
  })

  it('is cancelled by a reschedule or a move back to drafts: their own send replaces it', async () => {
    const due = mark(Date.now() - 60 * 1000)
    docs = [
      doc('rescheduled', { status: 'scheduled', platform: 'linkedin', workspaceId: 'w', ourSideFailure: due }),
      doc('draft', { status: 'draft', platform: 'linkedin', workspaceId: 'w', ourSideFailure: due }),
      doc('deleted', { status: 'failed', platform: 'linkedin', workspaceId: 'w', deletedAt: Timestamp.now(), ourSideFailure: due }),
    ]
    expect(await (await GET()).json()).toMatchObject({ requeued: 0 })
    expect(requeue).not.toHaveBeenCalled()
  })
})

describe('a second share-limit refusal', () => {
  const parsed = parsePlatformError(new Error(SHARE_LIMIT), 'linkedin')

  it('is final, on the held send or any send the owner made since', () => {
    expect(linkedInShareLimitStep('linkedin', parsed, { kind: 'linkedin_share_limit' })).toBe('final')
  })

  it('drops the mark, so nothing retries it, with advice for a post already retried', () => {
    // A final step never sets autoRetry, and a failure without it deletes the mark.
    expect(ROUTE).toContain('giveUp && post.ourSideFailure')
    expect(ROUTE).toContain("} else if (shareLimitStep === 'final') {")
    expect(ROUTE).toContain('cleaned.actionableAdvice = LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE')
    expect(LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE).toContain('sent it a second time')
    expect(LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE).toContain('will not send it again on its own')
    expect(LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE).not.toContain('—')
  })
})

describe('the failure email and events', () => {
  const render = (props: Record<string, unknown>, locale: 'en' | 'es') =>
    [
      renderLiquid(firstPublishFailed.subject, props, locale),
      visibleText(renderLiquid(firstPublishFailed.html, props, locale)),
      renderLiquid(firstPublishFailed.text, props, locale),
    ].join('\n')
  const base = { platform: 'linkedin', reason: 'platform_rejected', failure_kind: 'wait', auto_retry: false }

  it('reads a held LinkedIn post as held, not failed', () => {
    const held = { ...base, auto_retry: true, retry_after: '2026-12-01T09:14:00.000Z', share_limit_hold: true }
    const en = render(held, 'en')
    expect(en).toContain('Your LinkedIn post goes out again tomorrow')
    expect(en).toContain('sends it again on its own, once, 24 hours after LinkedIn refused it')
    expect(en).not.toContain('did not go out')
    expect(en).not.toContain('midnight Pacific')
    const es = render(held, 'es')
    expect(es).toContain('Tu post de LinkedIn se vuelve a enviar mañana')
    expect(es).not.toContain('no se ha publicado')
    expect(ROUTE).toContain("share_limit_hold: ourSideKind === 'linkedin_share_limit'")
  })

  it('tells the owner it did not go out once the held send is refused too', () => {
    const en = render({ ...base, retry_after: null, share_limit_hold: false, share_limit_retried: true }, 'en')
    expect(en).toContain('Your LinkedIn post did not go out')
  })

  it('sends no post.failed webhook or Slack message while the post waits', () => {
    expect(ROUTE).toContain("reason !== 'already_failed' && !extra?.retry_after")
  })
})
