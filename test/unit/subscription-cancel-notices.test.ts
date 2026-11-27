/**
 * The cancellation emails' events (#3394): `subscription_cancel_scheduled`
 * once per period when a paid plan is set to end, `subscription_ending` from
 * the hourly sweep `CANCEL_ENDING_NOTICE_DAYS` before the end (once, and only
 * while Stripe still says it ends), and `subscription_cancelled` with what the
 * drop to Free changed.
 */

const DAY = 86_400_000
const NOW = Date.parse('2026-11-25T09:00:00Z')

const ts = (ms: number) => ({ toMillis: () => ms })

let users: Array<{ id: string; data: Record<string, unknown> }>
let events: Array<{ id: string; event: string; props: Record<string, unknown> }>
let userUpdates: Array<{ id: string; fields: Record<string, unknown> }>
let queries: Array<Array<[string, string, number]>>
/** Subscriptions Stripe still has set to end, by id. */
let stillCancelling: Set<string>
let stripeChecks: string[]
let accounts = 4
let scheduledAfterEnd = 9
/** What `planFreePostHold` plans for the drop, and what it was asked. */
let plannedHold = { overCap: 2, onPausedAccounts: 3, kept: 4 }
let holdInputs: Array<{ userId: string; fromMs: number; pausingAccountIds: ReadonlySet<string> }>

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const filters: Array<[string, string, number]> = []
      const query = {
        where: (field: string, op: string, value: { toMillis: () => number }) => {
          filters.push([field, op, value.toMillis()])
          return query
        },
        doc: (id: string) => ({
          update: async (fields: Record<string, unknown>) => {
            userUpdates.push({ id, fields })
          },
        }),
        get: async () => {
          queries.push(filters)
          return {
            docs: users.map((u) => ({
              id: u.id,
              data: () => u.data,
              ref: {
                update: async (fields: Record<string, unknown>) => {
                  userUpdates.push({ id: u.id, fields })
                  Object.assign(u.data, fields)
                },
              },
            })),
          }
        },
      }
      return query
    },
  }),
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (id: string, event: string, props: Record<string, unknown>) => {
    events.push({ id, event, props })
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: async () => accounts,
  countCommittedPosts: async () => 24,
  getPostQuotaSnapshot: async () => ({
    used: 12,
    cycle: { start: new Date('2026-12-01T00:00:00Z'), end: new Date('2027-01-01T00:00:00Z') },
  }),
}))
jest.mock('@/lib/billing/pro-subscription', () => ({
  cancellationStillScheduled: async (id: string) => {
    stripeChecks.push(id)
    return stillCancelling.has(id)
  },
  freeAccountSplitFacts: async () => ({ paused_accounts_en: 'Instagram (acme) and Threads (acme)', kept_accounts: 2 }),
  accountIdsPausedOnFree: async () => ['acc_ig', 'acc_threads'],
}))
jest.mock('@/lib/billing/trial-end-posts', () => ({
  planFreePostHold: async (input: { userId: string; fromMs: number; pausingAccountIds: ReadonlySet<string> }) => {
    holdInputs.push(input)
    return { hold: new Array(plannedHold.overCap + plannedHold.onPausedAccounts).fill({}), ...plannedHold }
  },
}))
jest.mock('@/lib/billing/pro-trial-sweep', () => ({ countScheduledAfter: async () => scheduledAfterEnd }))
jest.mock('@/lib/billing/trial-deadline', () => ({
  userTimeZone: async () => 'Europe/Madrid',
  localMomentFacts: jest.requireActual('@/lib/billing/trial-deadline').localMomentFacts,
}))

import {
  CANCEL_ENDING_NOTICE_DAYS,
  notifyCancelScheduled,
  notifyPlanEnded,
  sweepCancelledPlans,
} from '@/lib/billing/subscription-cancel-notices'

/** A Business payer set to end at `endMs`. */
const cancelling = (id: string, endMs: number, extra: Record<string, unknown> = {}) => ({
  id,
  data: {
    proSubscriptionId: `sub_${id}`,
    proStatus: 'active',
    proPlan: 'business',
    proInterval: 'year',
    proCancelAtPeriodEnd: true,
    proCurrentPeriodEnd: ts(endMs),
    ...extra,
  } as Record<string, unknown>,
})

beforeEach(() => {
  users = []
  events = []
  userUpdates = []
  queries = []
  stillCancelling = new Set()
  stripeChecks = []
  accounts = 4
  scheduledAfterEnd = 9
  plannedHold = { overCap: 2, onPausedAccounts: 3, kept: 4 }
  holdInputs = []
})

describe('notifyCancelScheduled', () => {
  const end = NOW + 20 * DAY

  it('fires once with the plan, the end and what Free will change', async () => {
    const sent = await notifyCancelScheduled(
      'u1',
      { proPlan: 'business', proStatus: 'active' },
      { subscriptionId: 'sub_1', plan: 'business', interval: 'month', endMs: end },
      NOW
    )
    expect(sent).toBe(true)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      id: 'u1',
      event: 'subscription_cancel_scheduled',
      props: {
        plan: 'business',
        plan_id: 'business',
        plan_name: 'Business',
        interval: 'month',
        subscription_id: 'sub_1',
        ends_at: new Date(end).toISOString(),
        ends_on_en: 'December 15',
        ends_on_es: '15 de diciembre',
        end_at_en: 'December 15 at 10:00 (Madrid time)',
        end_at_es: '15 de diciembre a las 10:00 (hora de Madrid)',
        days_left: 20,
        accounts: 4,
        accounts_over_free: 2,
        paused_accounts_en: 'Instagram (acme) and Threads (acme)',
        scheduled_after_end: 9,
        // The drop's own plan (#3399): what goes back to drafts, and why.
        posts_to_drafts: 5,
        posts_to_drafts_over_cap: 2,
        posts_to_drafts_paused: 3,
        scheduled_on_paused: 3,
        scheduled_kept_after_end: 4,
        free_posts_per_month: 10,
        posts_last_30d: 24,
        posts_last_30d_over_free: 14,
        keep_plan_url: 'https://antwork.io/billing',
      },
    })
    // Planned from the end, with the accounts Free will pause: what the drop then moves.
    expect(holdInputs).toHaveLength(1)
    expect(holdInputs[0]).toMatchObject({ userId: 'u1', fromMs: end })
    expect([...holdInputs[0].pausingAccountIds]).toEqual(['acc_ig', 'acc_threads'])
    // Latched for this period only; the ending notice is still to come.
    expect(userUpdates).toEqual([{ id: 'u1', fields: { proCancelScheduledNotifiedFor: end } }])
  })

  it('sends nothing twice in one period, so a cancel, undo and cancel again sends one', async () => {
    const sent = await notifyCancelScheduled(
      'u1',
      { proCancelScheduledNotifiedFor: end },
      { subscriptionId: 'sub_1', plan: 'business', interval: 'month', endMs: end },
      NOW
    )
    expect(sent).toBe(false)
    expect(events).toHaveLength(0)
  })

  it('moves nothing when the queue fits Free, and names Pro by its public id', async () => {
    accounts = 2
    plannedHold = { overCap: 0, onPausedAccounts: 0, kept: 9 }
    await notifyCancelScheduled(
      'u1',
      {},
      { subscriptionId: 'sub_1', plan: 'builder', interval: 'year', endMs: end },
      NOW
    )
    expect(events[0].props).toMatchObject({
      plan_id: 'pro',
      plan_name: 'Pro',
      accounts_over_free: 0,
      posts_to_drafts: 0,
      scheduled_on_paused: 0,
      scheduled_kept_after_end: 9,
    })
  })

  it('gives the year of an end in a later year, so a yearly plan does not read as already ended (#3491)', async () => {
    const yearOut = Date.parse('2027-11-23T09:00:00Z')
    await notifyCancelScheduled(
      'u1',
      {},
      { subscriptionId: 'sub_1', plan: 'builder', interval: 'year', endMs: yearOut },
      NOW
    )
    expect(events[0].props).toMatchObject({
      ends_on_en: 'November 23, 2027',
      ends_on_es: '23 de noviembre de 2027',
      end_at_en: 'November 23, 2027 at 10:00 (Madrid time)',
      end_at_es: '23 de noviembre de 2027 a las 10:00 (hora de Madrid)',
    })
  })

  it('inside the notice window, latches the ending notice too so the two never land together', async () => {
    const soon = NOW + DAY
    await notifyCancelScheduled(
      'u1',
      {},
      { subscriptionId: 'sub_1', plan: 'business', interval: 'month', endMs: soon },
      NOW
    )
    expect(userUpdates[0].fields).toEqual({ proCancelScheduledNotifiedFor: soon, proCancelEndingNotifiedFor: soon })

    users = [cancelling('u1', soon, { proCancelEndingNotifiedFor: soon })]
    stillCancelling.add('sub_u1')
    expect(await sweepCancelledPlans(NOW)).toEqual({ plansEnding: 0 })
  })
})

describe('sweepCancelledPlans', () => {
  it(`reads only the periods ending in the next ${CANCEL_ENDING_NOTICE_DAYS} days`, async () => {
    await sweepCancelledPlans(NOW)
    expect(queries[0]).toEqual([
      ['proCurrentPeriodEnd', '>', NOW],
      ['proCurrentPeriodEnd', '<=', NOW + CANCEL_ENDING_NOTICE_DAYS * DAY],
    ])
  })

  it('sends the ending notice to a plan still set to end, with its stakes', async () => {
    const end = NOW + CANCEL_ENDING_NOTICE_DAYS * DAY - 60_000
    users = [cancelling('u1', end)]
    stillCancelling.add('sub_u1')
    expect(await sweepCancelledPlans(NOW)).toEqual({ plansEnding: 1 })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      id: 'u1',
      event: 'subscription_ending',
      props: {
        plan: 'business',
        plan_name: 'Business',
        interval: 'year',
        subscription_id: 'sub_u1',
        days_left: CANCEL_ENDING_NOTICE_DAYS,
        accounts_over_free: 2,
        posts_to_drafts: 5,
        posts_to_drafts_over_cap: 2,
        posts_to_drafts_paused: 3,
        scheduled_kept_after_end: 4,
        posts_last_30d_over_free: 14,
      },
    })
    expect(holdInputs[0]).toMatchObject({ userId: 'u1', fromMs: end })
    expect(users[0].data.proCancelEndingNotifiedFor).toBe(end)
  })

  it('is idempotent: a second run in the same period sends nothing', async () => {
    users = [cancelling('u1', NOW + DAY)]
    stillCancelling.add('sub_u1')
    expect(await sweepCancelledPlans(NOW)).toEqual({ plansEnding: 1 })
    expect(await sweepCancelledPlans(NOW + 60 * 60 * 1000)).toEqual({ plansEnding: 0 })
    expect(events).toHaveLength(1)
    // Latched before asking Stripe again.
    expect(stripeChecks).toEqual(['sub_u1'])
  })

  it('sends again for a later period: the latch is the period end, not the user', async () => {
    users = [cancelling('u1', NOW + DAY, { proCancelEndingNotifiedFor: NOW - 300 * DAY })]
    stillCancelling.add('sub_u1')
    expect(await sweepCancelledPlans(NOW)).toEqual({ plansEnding: 1 })
  })

  it('skips a plan that renews, and an undo the user document already shows', async () => {
    users = [cancelling('renews', NOW + DAY, { proCancelAtPeriodEnd: false })]
    expect(await sweepCancelledPlans(NOW)).toEqual({ plansEnding: 0 })
    expect(stripeChecks).toEqual([])
  })

  it('skips an undo Stripe has but the webhook has not written yet', async () => {
    users = [cancelling('undone', NOW + DAY)]
    expect(await sweepCancelledPlans(NOW)).toEqual({ plansEnding: 0 })
    expect(stripeChecks).toEqual(['sub_undone'])
    expect(events).toHaveLength(0)
    expect(userUpdates).toHaveLength(0)
  })

  it('skips a subscription that is no longer live', async () => {
    users = [cancelling('gone', NOW + DAY, { proStatus: 'canceled' })]
    stillCancelling.add('sub_gone')
    expect(await sweepCancelledPlans(NOW)).toEqual({ plansEnding: 0 })
  })
})

describe('notifyPlanEnded', () => {
  it('records the end as subscription_cancelled, with what the drop changed and the way back', async () => {
    await notifyPlanEnded(
      'u1',
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale', proInterval: 'year' },
      { paused: 2, held: { moved: 7, overCap: 5, onPausedAccounts: 2, kept: 10 } },
      NOW
    )
    expect(events).toEqual([
      {
        id: 'u1',
        event: 'subscription_cancelled',
        props: expect.objectContaining({
          billing_model: 'plans',
          plan: 'scale',
          plan_id: 'scale',
          plan_name: 'Scale',
          previous_plan: 'scale',
          checkout_interval: 'year',
          accounts: 6,
          accounts_paused: 2,
          paused_accounts_en: 'Instagram (acme) and Threads (acme)',
          posts_this_month: 12,
          free_posts_per_month: 10,
          posts_reset_on_en: 'January 1',
          ended_on_en: 'November 25',
          // The queue as the end left it (#3399), named as on `pro_trial_ended`.
          posts_moved_to_drafts: 7,
          posts_moved_over_cap: 5,
          posts_moved_paused: 2,
          posts_kept_scheduled: 10,
        }),
      },
    ])
  })

  it('names no accounts when nothing was paused', async () => {
    await notifyPlanEnded(
      'u1',
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
      { paused: 0, held: { moved: 0, overCap: 0, onPausedAccounts: 0, kept: 3 } },
      NOW
    )
    expect(events[0].props).toMatchObject({
      plan_id: 'pro',
      accounts_paused: 0,
      checkout_interval: 'month',
      posts_moved_to_drafts: 0,
      posts_kept_scheduled: 3,
    })
    expect(events[0].props).not.toHaveProperty('paused_accounts_en')
  })
})
