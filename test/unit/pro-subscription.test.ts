/**
 * The paid subscription (Free / Pro / Business / Scale / Agency plans): pausing and
 * restoring accounts to match the tier, mirroring the Stripe subscription onto
 * the user, and switching between paid plans in place.
 */

process.env.STRIPE_SECRET_KEY ||= 'sk_test_dummy'

interface FakeAccount {
  id: string
  billingState?: string
  isActive?: boolean
  workspaceId: string
  firstConnectedAt: { toMillis: () => number }
  platform?: string
  accountName?: string
}

let userDoc: Record<string, unknown>
let userCreatedAtMs: number
let accounts: FakeAccount[]
let userUpdates: Array<Record<string, unknown>>
let events: string[]
/** Scheduled posts per account id, and the queries that counted them. */
let scheduledPosts: Record<string, number> = {}
/** Posts published in the use window per account id (`accountsInKeepOrder`). */
let publishedPosts: Record<string, number> = {}
const postQueries: Array<Array<[string, string, unknown]>> = []

const at = (ms: number) => ({ toMillis: () => ms })

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ toMillis: () => Date.now() }), fromMillis: (ms: number) => ({ toMillis: () => ms }) },
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: () => ({
            get: async () => ({ data: () => userDoc, createTime: at(userCreatedAtMs) }),
            update: async (fields: Record<string, unknown>) => {
              userUpdates.push(fields)
              userDoc = { ...userDoc, ...fields }
            },
          }),
        }
      }
      if (name === 'workspaces') {
        // No deleted workspaces (`withoutDeletedWorkspaces`): every account counts.
        const none = { where: () => none, get: async () => ({ docs: [] }) }
        return { doc: () => ({ update: async () => {} }), where: () => none }
      }
      if (name === 'posts') {
        // Immutable, like a Firestore query: each `where` is a new query.
        const query = (filters: Array<[string, string, unknown]>): unknown => ({
          where: (field: string, op: string, value: unknown) => query([...filters, [field, op, value]]),
          orderBy: () => query(filters),
          count: () => ({
            get: async () => {
              postQueries.push(filters)
              const account = filters.find(([f]) => f === 'accountId')?.[2] as string
              const published = filters.some(([f, , v]) => f === 'status' && v === 'published')
              return { data: () => ({ count: (published ? publishedPosts : scheduledPosts)[account] ?? 0 }) }
            },
          }),
        })
        return query([])
      }
      return {
        where: () => ({
          get: async () => ({
            docs: accounts.map((account) => ({
              id: account.id,
              data: () => account,
              ref: {
                update: async (fields: Record<string, unknown>) => {
                  Object.assign(account, fields)
                },
              },
            })),
          }),
        }),
      }
    },
  }),
}))
jest.mock('@/lib/billing/billing-model', () => ({ getBillingModel: async () => 'plans' }))
/** Each event with its properties, for the ones a test reads (#3411). */
let eventProps: Array<Record<string, unknown>> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props?: Record<string, unknown>) => {
    events.push(event)
    eventProps.push({ event, ...props })
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
/** Paused accounts left when the sync put held posts back (`restoreTrialHeldPosts`), per call. */
let restoreCalls: number[] = []
jest.mock('@/lib/billing/restore-held-posts', () => ({
  restoreTrialHeldPosts: async () => {
    restoreCalls.push(accounts.filter((a) => a.billingState === 'paused').length)
    return { restored: 0, past: 0, stillPaused: 0, refused: 0 }
  },
}))
const stripeCalls: string[] = []
let liveSubscription: Record<string, unknown> = { id: 'sub_1', items: { data: [] } }
let subscriptionUpdates: Array<Record<string, unknown>> = []
/** Stripe refuses the update that records a cancellation's reason. */
let refuseCancellationDetails = false
let listedSubscriptions: Array<Record<string, unknown>> = []
/** Customers Stripe holds under an email, as `customers.list({ email })` answers. */
let customersByEmail: Record<string, string[]> = {}
const customerLists: string[] = []
const coupons: Record<string, Record<string, unknown>> = {
  'grandfathered-pro-500': { id: 'grandfathered-pro-500', amount_off: 1000 },
  half: { id: 'half', percent_off: 50 },
  'half-first-month': { id: 'half-first-month', percent_off: 50, valid: true },
  spent: { id: 'spent', percent_off: 50, valid: false },
  'test-trial-end-coupon': { id: 'test-trial-end-coupon', percent_off: 25, valid: true },
  'test-trial-yearly-coupon': { id: 'test-trial-yearly-coupon', percent_off: 50, valid: true },
}
let previewInvoice: Record<string, unknown> = { amount_due: 1691, total: 1691, currency: 'usd' }
const previewCalls: Array<Record<string, unknown>> = []
const checkoutCalls: Array<Record<string, unknown>> = []
/** `true`: Stripe refuses a session's discount; an object: it refuses every session with that error. */
let refuseDiscounts: boolean | Record<string, unknown> = false
const itemCalls: Array<Record<string, unknown>> = []
/** The user's existing Stripe customer, as `findStripeCustomer` answers. */
let existingCustomer: string | null = 'cus_1'
let checkoutCustomer: Record<string, unknown> = { id: 'cus_new', metadata: {} }
const customerUpdates: Array<Record<string, unknown>> = []
/** The renewal a waiting downgrade takes over at. */
const PERIOD_END = Math.floor(Date.now() / 1000) + 10 * 86_400
let scheduleUpdates: Array<Record<string, unknown>> = []
let scheduleReleases = 0
jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    customers: {
      retrieve: async () => checkoutCustomer,
      list: async (params: { email: string }) => {
        customerLists.push(params.email)
        return { data: (customersByEmail[params.email] ?? []).map((id) => ({ id })) }
      },
      update: async (_id: string, params: Record<string, unknown>) => {
        customerUpdates.push(params)
      },
    },
    checkout: {
      sessions: {
        create: async (params: Record<string, unknown>) => {
          checkoutCalls.push(params)
          if (refuseDiscounts && (params.discounts || refuseDiscounts !== true)) {
            throw Object.assign(
              new Error('No such coupon'),
              refuseDiscounts === true
                ? { type: 'StripeInvalidRequestError', code: 'resource_missing', param: 'discounts[0][coupon]' }
                : refuseDiscounts
            )
          }
          return { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' }
        },
      },
    },
    subscriptions: {
      retrieve: async () => { stripeCalls.push('retrieve'); return liveSubscription },
      list: async (params: { customer: string }) => ({
        data: listedSubscriptions.filter((sub) => !sub.customer || sub.customer === params.customer),
      }),
      update: async (_id: string, params: Record<string, unknown>) => {
        stripeCalls.push('subscription.update')
        if (refuseCancellationDetails && params.cancellation_details) throw new Error('Stripe is down')
        subscriptionUpdates.push(params)
        type Item = { id: string; price?: string; deleted?: boolean }
        const items: Item[] =
          (params.items as Item[] | undefined) ??
          (liveSubscription.items as { data: Array<{ id: string; price: { id: string } }> }).data.map(
            (item) => ({ id: item.id, price: item.price.id })
          )
        return {
          ...liveSubscription,
          status: 'active',
          cancel_at_period_end: params.cancel_at_period_end === true,
          metadata: { flow: 'pro_plan', firebase_uid: 'u1' },
          items: {
            data: items
              .filter((item) => !item.deleted)
              .map((item) => ({ id: item.id, price: { id: item.price }, current_period_end: 1_900_000_000 })),
          },
        }
      },
    },
    coupons: {
      retrieve: async (id: string) => {
        if (!coupons[id]) throw new Error(`No such coupon: '${id}'`)
        return coupons[id]
      },
    },
    promotionCodes: {
      list: async (params: { code: string }) => ({
        data: params.code === 'HALFFIRST' ? [{ id: 'promo_1' }] : [],
      }),
    },
    invoices: {
      createPreview: async (params: Record<string, unknown>) => {
        previewCalls.push(params)
        return previewInvoice
      },
    },
    subscriptionSchedules: {
      create: async () => {
        stripeCalls.push('schedule.create')
        liveSubscription = { ...liveSubscription, schedule: 'sub_sched_1' }
        const items = (liveSubscription.items as { data: Array<{ price: { id: string }; quantity?: number }> }).data
        return {
          id: 'sub_sched_1',
          phases: [
            {
              items: items.map((item) => ({ price: item.price.id, quantity: item.quantity ?? 1 })),
              discounts: [],
              start_date: PERIOD_END - 30 * 86_400,
              end_date: PERIOD_END,
            },
          ],
        }
      },
      update: async (_id: string, params: Record<string, unknown>) => {
        scheduleUpdates.push(params)
      },
      release: async () => {
        scheduleReleases += 1
        const { schedule: _released, ...rest } = liveSubscription
        liveSubscription = rest
      },
      retrieve: async () => {
        const phases = (scheduleUpdates.at(-1)?.phases ?? []) as Array<Record<string, unknown>>
        return {
          status: 'active',
          phases: phases.map((phase, i) => ({ ...phase, start_date: i === 0 ? PERIOD_END - 30 * 86_400 : PERIOD_END })),
        }
      },
    },
    subscriptionItems: {
      create: async (params: Record<string, unknown>) => { stripeCalls.push('create'); itemCalls.push(params) },
      update: async (_id: string, params: Record<string, unknown>) => { stripeCalls.push('update'); itemCalls.push(params) },
      del: async () => { stripeCalls.push('del') },
    },
  }))
)
jest.mock('@/lib/stripe-retry', () => ({ retryStripeCall: (fn: () => unknown) => fn() }))
jest.mock('@/services/stripe-customer-service', () => ({
  StripeCustomerService: { findStripeCustomer: async () => existingCustomer },
}))
// The real `plans-price-ids` on a stand-in price file: only Agency bills
// extras, and Business's old extra price (`price_extra_*`, removed
// 2026-10-28) is no plans price, so `plansPriceKind` answers null for it. The
// `*_old_*` ids are retired prices (#3550): no longer sold, still recognised.
jest.mock('../../config/stripe/plans-price-ids.dev.json', () => {
  const set = (name: string) => ({ productId: `prod_${name}`, monthly: `price_${name}_m`, yearly: `price_${name}_y` })
  const old = (name: string) => [{ monthly: `price_${name}_old_m`, yearly: `price_${name}_old_y` }]
  return {
    builder: set('builder'),
    business: set('business'),
    scale: set('scale'),
    agency: set('agency'),
    agencyExtraAccount: set('agency_extra'),
    // The trial's first-month coupon (invented id).
    trialOffer: { couponId: 'test-trial-end-coupon' },
    retired: {
      builder: old('builder'),
      business: old('business'),
      scale: old('scale'),
      agency: old('agency'),
      agencyExtraAccount: old('agency_extra'),
    },
  }
})

/** What the sync asked the cancellation emails to send (#3394). */
const cancelNotices: Array<{ kind: 'scheduled' | 'ended'; userId: string; input: Record<string, unknown> }> = []
jest.mock('@/lib/billing/subscription-cancel-notices', () => ({
  notifyCancelScheduled: async (userId: string, _user: unknown, input: Record<string, unknown>) => {
    cancelNotices.push({ kind: 'scheduled', userId, input })
    return true
  },
  notifyPlanEnded: async (userId: string, _user: unknown, input: Record<string, unknown>) => {
    cancelNotices.push({ kind: 'ended', userId, input })
  },
}))

/** The drop's hold of the queue past Free (#3399): what the sync asked it, and its answer. */
const holds: Array<{ userId: string; fromMs: number; paused: number }> = []
let holdResult = { moved: 0, overCap: 0, onPausedAccounts: 0, kept: 0 }
jest.mock('@/lib/billing/trial-end-posts', () => ({
  holdPostsOverFree: async (input: { userId: string; fromMs: number }) => {
    // Runs after the pause, so the posts on the paused accounts go to draft too.
    holds.push({ ...input, paused: accounts.filter((a) => a.billingState === 'paused').length })
    return holdResult
  },
}))

/** The hold when Stripe cancels a plan after a failed renewal: which accounts it was given. */
const pastDueHolds: string[][] = []
jest.mock('@/lib/billing/hold-paused-account-posts', () => ({
  holdPostsOnPausedAccounts: async (_userId: string, ids: ReadonlySet<string>) => {
    pastDueHolds.push([...ids].sort())
    return ids.size
  },
}))

import {
  createProCheckoutSession,
  syncExtraAccounts,
  subscriptionAmountCents,
  changePaidPlan,
  previewPaidPlanChange,
  planChangeDiscounts,
  CompedPlanError,
  refreshProSubscription,
  setPaidPlanCancellation,
  enforcePlanAccountLimit,
  scheduledPostsOnPausingAccounts,
  freeAccountSplitFacts,
  extraAccountQuantity,
  isProPlanSubscription,
  syncProSubscription,
  itemUnitAmount,
} from '@/lib/billing/pro-subscription'
import { PLANS } from '@/lib/billing/entitlements'
import { resetTrialOfferCouponCache } from '@/lib/billing/trial-end-offer-server'

const DAY = 86_400_000

// The yearly offers' coupons, as Stripe holds them; a test takes one away.
for (const id of [PLANS.foundingOffer.couponId, PLANS.blackFridayOffer.couponId, 'test-launch-coupon', 'test-holiday-coupon']) {
  coupons[id] = { id, percent_off: 50, valid: true }
}

function seed(n: number, state = 'billable') {
  accounts = Array.from({ length: n }, (_, i) => ({
    id: `a${i}`,
    billingState: state,
    isActive: state === 'billable',
    workspaceId: 'ws1',
    firstConnectedAt: at(1_000 + i),
  }))
}

beforeEach(() => {
  userDoc = {}
  userCreatedAtMs = Date.now() - 30 * DAY
  userUpdates = []
  events = []
  eventProps = []
  stripeCalls.length = 0
  subscriptionUpdates = []
  refuseCancellationDetails = false
  liveSubscription = { id: 'sub_1', items: { data: [] } }
  listedSubscriptions = []
  customersByEmail = {}
  customerLists.length = 0
  previewInvoice = { amount_due: 1691, total: 1691, currency: 'usd' }
  checkoutCalls.length = 0
  existingCustomer = 'cus_1'
  checkoutCustomer = { id: 'cus_new', metadata: {} }
  customerUpdates.length = 0
  itemCalls.length = 0
  scheduleUpdates = []
  scheduleReleases = 0
  scheduledPosts = {}
  publishedPosts = {}
  postQueries.length = 0
  cancelNotices.length = 0
  holds.length = 0
  holdResult = { moved: 0, overCap: 0, onPausedAccounts: 0, kept: 0 }
  seed(0)
})

describe('enforcePlanAccountLimit', () => {
  it('pauses the newest accounts above Free\'s 2 once the trial is over', async () => {
    seed(5)
    const moved = await enforcePlanAccountLimit('u1')
    expect(moved).toEqual({ paused: 3, restored: 0 })
    expect(accounts.map((a) => a.billingState)).toEqual([
      'billable',
      'billable',
      'paused',
      'paused',
      'paused',
    ])
    expect(events).toContain('plan_accounts_paused')
  })

  // 2026-11-14: a trial that ended kept the two accounts connected first and
  // paused the Google Business profile a daily routine posted to.
  it('keeps the accounts posted to most, not the oldest', async () => {
    seed(5)
    publishedPosts = { a2: 15, a4: 14 }
    scheduledPosts = { a0: 1 }
    expect(await enforcePlanAccountLimit('u1')).toEqual({ paused: 3, restored: 0 })
    expect(accounts.filter((a) => a.billingState === 'billable').map((a) => a.id)).toEqual(['a2', 'a4'])
  })

  it('counts posts still scheduled as use, and keeps the oldest among equals', async () => {
    seed(4)
    scheduledPosts = { a3: 2 }
    await enforcePlanAccountLimit('u1')
    expect(accounts.filter((a) => a.billingState === 'billable').map((a) => a.id)).toEqual(['a0', 'a3'])
  })

  it('reads no posts when nothing is above the limit', async () => {
    seed(2)
    await enforcePlanAccountLimit('u1')
    expect(postQueries).toEqual([])
  })

  it("holds a new sign-up inside the derived trial to Pro's 5", async () => {
    userCreatedAtMs = Date.now() - 2 * DAY
    seed(5)
    expect(await enforcePlanAccountLimit('u1')).toEqual({ paused: 0, restored: 0 })
    seed(7)
    expect(await enforcePlanAccountLimit('u1')).toEqual({ paused: 2, restored: 0 })
  })

  // Business sells no extras since 2026-10-28: above its 10 it pauses, like Pro.
  it("pauses the newest accounts above Business's 10, billing no extras", async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
    liveSubscription = { id: 'sub_1', items: { data: [{ id: 'si_plan', price: { id: 'price_business_m' } }] } }
    seed(14)
    expect((await enforcePlanAccountLimit('u1')).paused).toBe(4)
    expect(accounts.filter((a) => a.billingState === 'paused').map((a) => a.id)).toEqual([
      'a10',
      'a11',
      'a12',
      'a13',
    ])
    expect(itemCalls).toEqual([])
    expect(stripeCalls.filter((c) => c !== 'retrieve')).toEqual([])
  })

  it("drops an extra-account item left on Business's retired price, without crashing", async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
    liveSubscription = {
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_business_m' } },
          { id: 'si_extra', price: { id: 'price_extra_m' }, quantity: 2 },
        ],
      },
    }
    seed(12)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await enforcePlanAccountLimit('u1')).paused).toBe(2)
    expect(stripeCalls).toContain('del')
    expect(itemCalls).toEqual([])
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it("pauses the newest accounts above Scale's 30, billing no extras", async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale', proInterval: 'month' }
    liveSubscription = { id: 'sub_1', items: { data: [{ id: 'si_plan', price: { id: 'price_scale_m' } }] } }
    seed(33)
    expect((await enforcePlanAccountLimit('u1')).paused).toBe(3)
    expect(itemCalls).toEqual([])
  })

  it('pauses nothing on Agency, and bills above 100 at its own extra price', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency', proInterval: 'year' }
    liveSubscription = { id: 'sub_1', items: { data: [{ id: 'si_plan', price: { id: 'price_agency_y' } }] } }
    seed(103)
    expect((await enforcePlanAccountLimit('u1')).paused).toBe(0)
    expect(itemCalls).toEqual([
      expect.objectContaining({ price: 'price_agency_extra_y', quantity: 3 }),
    ])
  })

  it('restores paused accounts, oldest first, when there is room', async () => {
    seed(1)
    accounts.push(
      { id: 'p1', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(5_000) },
      { id: 'p2', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(6_000) }
    )
    expect(await enforcePlanAccountLimit('u1')).toEqual({ paused: 0, restored: 1 })
    expect(accounts.find((a) => a.id === 'p1')!.billingState).toBe('billable')
    expect(accounts.find((a) => a.id === 'p2')!.billingState).toBe('paused')
  })
})

describe('extra accounts', () => {
  it('bills none on Business, which pauses above 10 instead', () => {
    expect(extraAccountQuantity('business', 3)).toBe(0)
    expect(extraAccountQuantity('business', 10)).toBe(0)
    expect(extraAccountQuantity('business', 13)).toBe(0)
  })

  it('bills none on Scale, which pauses above 30 instead', () => {
    expect(extraAccountQuantity('scale', 30)).toBe(0)
    expect(extraAccountQuantity('scale', 45)).toBe(0)
  })

  it("bills only what is above Agency's 100", () => {
    expect(extraAccountQuantity('agency', 13)).toBe(0)
    expect(extraAccountQuantity('agency', 100)).toBe(0)
    expect(extraAccountQuantity('agency', 104)).toBe(4)
  })

  it('bills none on Pro, which pauses instead', () => {
    expect(extraAccountQuantity('builder', 40)).toBe(0)
  })

  it('charges an added extra from today and credits nothing for a removed one', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency', proInterval: 'month' }
    const extra = (quantity: number) => ({
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_agency_m' } },
          { id: 'si_extra', price: { id: 'price_agency_extra_m' }, quantity },
        ],
      },
    })
    liveSubscription = extra(3)
    seed(102)
    await syncExtraAccounts('u1')
    expect(itemCalls.at(-1)).toMatchObject({ quantity: 2, proration_behavior: 'none' })
    liveSubscription = extra(1)
    await syncExtraAccounts('u1')
    expect(itemCalls.at(-1)).toMatchObject({ quantity: 2, proration_behavior: 'create_prorations' })
  })
})

describe('syncProSubscription', () => {
  const subscription = (status: string, id = 'sub_1', price = 'price_business_m') =>
    ({
      id,
      status,
      metadata: { flow: 'pro_plan', firebase_uid: 'u1' },
      items: { data: [{ price: { id: price }, current_period_end: 1_900_000_000 }] },
    }) as never

  it('recognises its own subscriptions by flow', () => {
    expect(isProPlanSubscription(subscription('active'))).toBe(true)
    expect(isProPlanSubscription({ metadata: { flow: 'account_billing' } } as never)).toBe(false)
  })

  it('mirrors an active subscription and records the conversion', async () => {
    await syncProSubscription(subscription('active'))
    expect(userUpdates[0]).toMatchObject({
      proSubscriptionId: 'sub_1',
      proStatus: 'active',
      proPlan: 'business',
      proInterval: 'month',
    })
    expect(events).toContain('pro_subscribed')
  })

  it('names Pro from its price', async () => {
    await syncProSubscription(subscription('active', 'sub_1', 'price_builder_m'))
    expect(userUpdates[0]).toMatchObject({ proPlan: 'builder' })
  })

  it('names Agency from its price', async () => {
    await syncProSubscription(subscription('active', 'sub_1', 'price_agency_y'))
    expect(userUpdates[0]).toMatchObject({ proPlan: 'agency', proInterval: 'year' })
  })

  it('records the end and pauses accounts down to Free when the plan is cancelled', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
    seed(6)
    await syncProSubscription(subscription('canceled'))
    expect(events).toContain('pro_ended')
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(4)
  })

  it('pauses a Business user above 10 rather than adding an extra-account item', async () => {
    seed(12)
    await syncProSubscription(subscription('active'))
    expect(stripeCalls).toEqual([])
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(2)
  })

  it('pauses a Scale user above 30 rather than adding an extra-account item', async () => {
    seed(32)
    await syncProSubscription(subscription('active', 'sub_1', 'price_scale_m'))
    expect(userDoc.proPlan).toBe('scale')
    expect(stripeCalls).toEqual([])
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(2)
  })

  it('adds the extra-account item for an Agency user above 100, without refetching', async () => {
    seed(102)
    await syncProSubscription(subscription('active', 'sub_1', 'price_agency_m'))
    expect(stripeCalls).toEqual(['create'])
  })

  it('bills no extras on Pro, which pauses above 5 instead', async () => {
    seed(7)
    await syncProSubscription(subscription('active', 'sub_1', 'price_builder_m'))
    expect(stripeCalls).toEqual([])
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(2)
  })

  it('ignores a stale event for an older subscription', async () => {
    userDoc = { proSubscriptionId: 'sub_new', proStatus: 'active' }
    await syncProSubscription(subscription('canceled', 'sub_old'))
    expect(userUpdates).toHaveLength(0)
    expect(cancelNotices).toHaveLength(0)
  })

  describe('a failed renewal (past-due.ts)', () => {
    it('stamps the start of the grace once, and keeps it through the retries', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
      await syncProSubscription(subscription('past_due'))
      const stamp = userDoc.proPastDueSince as { toMillis: () => number }
      expect(stamp.toMillis()).toBeGreaterThan(Date.now() - 5_000)
      await syncProSubscription(subscription('past_due'))
      expect(userUpdates[1]).not.toHaveProperty('proPastDueSince')
      expect(userDoc.proPastDueSince).toBe(stamp)
    })

    it('does not start a fresh week for one already past due without a stamp', async () => {
      // Past due before the stamp existed: the cron stamps it from the invoice.
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'past_due', proPlan: 'business' }
      seed(8)
      await syncProSubscription(subscription('past_due'))
      expect(userUpdates[0]).not.toHaveProperty('proPastDueSince')
      expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
    })

    it('keeps the accounts while inside the grace', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
      seed(8)
      await syncProSubscription(subscription('past_due'))
      expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
      expect(events).not.toContain('pro_ended')
    })

    it("says you're back only when the pause email went out, and clears its latch", async () => {
      userDoc = {
        proSubscriptionId: 'sub_1',
        proStatus: 'past_due',
        proPlan: 'business',
        proPastDueSince: at(Date.now() - 9 * DAY),
        pastDuePausedNotifiedAt: at(Date.now() - 2 * DAY),
      }
      seed(4, 'paused')
      await syncProSubscription(subscription('active'))
      expect(eventProps.find((e) => e.event === 'payment_recovered')).toMatchObject({
        after_pause: true,
        plan_name: 'Business',
      })
      expect(userDoc.pastDuePausedNotifiedAt).toBe('__delete__')
      expect(userDoc.pastDueRecoveredAt).toBeDefined()
    })

    it('sends no "you are back" for a payment inside the grace', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'past_due', proPlan: 'business', proPastDueSince: at(Date.now() - 2 * DAY) }
      await syncProSubscription(subscription('active'))
      expect(eventProps.find((e) => e.event === 'payment_recovered')).toMatchObject({ after_pause: false })
      expect(userDoc).not.toHaveProperty('pastDueRecoveredAt')
    })

    it('says the plan ended, once, and holds the posts on the paused accounts, when Stripe cancels it after the last retry', async () => {
      pastDueHolds.length = 0
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'past_due', proPlan: 'business', proPastDueSince: at(Date.now() - 12 * DAY) }
      seed(6)
      await syncProSubscription(subscription('canceled'))
      const paused = accounts.filter((a) => a.billingState === 'paused').map((a) => a.id).sort()
      expect(paused).toHaveLength(4)
      expect(pastDueHolds).toEqual([paused])
      expect(eventProps.filter((e) => e.event === 'subscription_ended_unpaid')).toEqual([
        expect.objectContaining({ plan_name: 'Business', subscription_id: 'sub_1', accounts_paused: 4 }),
      ])
      expect(userDoc.proPlanEndedUnpaidAt).toBeDefined()
      // A later sync of the same ended plan says nothing again.
      await syncProSubscription(subscription('canceled'))
      expect(eventProps.filter((e) => e.event === 'subscription_ended_unpaid')).toHaveLength(1)
    })

    it('says nothing of a failed payment for a plan the user cancelled', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proCancelAtPeriodEnd: true }
      seed(6)
      await syncProSubscription(subscription('canceled'))
      expect(events).not.toContain('subscription_ended_unpaid')
    })

    it('restores the plan and records the recovery when it is paid', async () => {
      userDoc = {
        proSubscriptionId: 'sub_1',
        proStatus: 'past_due',
        proPlan: 'business',
        proPastDueSince: at(Date.now() - 9 * DAY),
        proPastDueInvoiceUrl: 'https://invoice.stripe.com/i/x',
      }
      // Past the grace, the sweep paused the accounts above Free's.
      seed(4, 'paused')
      restoreCalls = []
      await syncProSubscription(subscription('active'))
      // The posts it held come back once the accounts are unpaused.
      expect(restoreCalls).toEqual([0])
      expect(userUpdates[0]).toMatchObject({ proPastDueSince: '__delete__', proPastDueInvoiceUrl: '__delete__' })
      expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
      expect(eventProps.find((e) => e.event === 'payment_recovered')).toMatchObject({
        plan: 'business',
        days_to_recover: 9,
        within_grace: false,
      })
      // Not a new subscription.
      expect(events).not.toContain('pro_subscribed')
    })

    it('records no recovery for a renewal that was never past due', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
      await syncProSubscription(subscription('active'))
      expect(events).not.toContain('payment_recovered')
      expect(userUpdates[0]).not.toHaveProperty('proPastDueSince')
    })
  })

  describe('cancellation emails (#3394)', () => {
    const cancelling = (extra: Record<string, unknown> = {}) =>
      ({ ...(subscription('active') as object), cancel_at_period_end: true, ...extra }) as never

    it('confirms a cancellation once, when the plan is first set to end', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proCancelAtPeriodEnd: false }
      await syncProSubscription(cancelling())
      expect(cancelNotices).toEqual([
        {
          kind: 'scheduled',
          userId: 'u1',
          input: { subscriptionId: 'sub_1', plan: 'business', interval: 'month', endMs: 1_900_000_000_000 },
        },
      ])
      // The webhook that follows our own cancel finds it already set: nothing more.
      await syncProSubscription(cancelling())
      expect(cancelNotices).toHaveLength(1)
    })

    it('sends nothing for a plan that renews, or a cancellation taken back', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proCancelAtPeriodEnd: true }
      await syncProSubscription(subscription('active'))
      expect(userDoc.proCancelAtPeriodEnd).toBe(false)
      await syncProSubscription(subscription('active'))
      expect(cancelNotices).toHaveLength(0)
    })

    it('reports the end of a cancelled plan with the accounts it paused', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proCancelAtPeriodEnd: true }
      seed(5)
      await syncProSubscription(subscription('canceled'))
      expect(cancelNotices).toEqual([
        { kind: 'ended', userId: 'u1', input: { paused: 3, held: { moved: 0, overCap: 0, onPausedAccounts: 0, kept: 0 } } },
      ])
    })

    it('reports an immediate cancellation from the portal as an end too', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
      await syncProSubscription({
        ...(subscription('canceled') as object),
        cancellation_details: { reason: 'cancellation_requested' },
      } as never)
      expect(cancelNotices.map((n) => n.kind)).toEqual(['ended'])
    })

    it('sends no cancellation email when the plan ended because a payment failed', async () => {
      userDoc = { proSubscriptionId: 'sub_1', proStatus: 'past_due', proPlan: 'business' }
      await syncProSubscription({
        ...(subscription('unpaid') as object),
        cancellation_details: { reason: 'payment_failed' },
      } as never)
      expect(events).toContain('pro_ended')
      expect(cancelNotices).toHaveLength(0)
    })
  })

  describe('the queue past Free at a cancelled plan\'s end (#3399)', () => {
    const payer = (extra: Record<string, unknown> = {}) => ({
      proSubscriptionId: 'sub_1',
      proStatus: 'active',
      proPlan: 'business',
      proCancelAtPeriodEnd: true,
      ...extra,
    })

    it('holds it once the plan ends, after the pause, and tells the email what moved', async () => {
      userDoc = payer()
      seed(5)
      holdResult = { moved: 7, overCap: 5, onPausedAccounts: 2, kept: 10 }
      const before = Date.now()
      await syncProSubscription(subscription('canceled'))
      expect(holds).toHaveLength(1)
      expect(holds[0]).toMatchObject({ userId: 'u1', paused: 3 })
      expect(holds[0].fromMs).toBeGreaterThanOrEqual(before)
      // Stamped for the in-app "you're on Free" notice.
      expect((userDoc.proPlanEndedAt as { toMillis: () => number }).toMillis()).toBe(holds[0].fromMs)
      expect(cancelNotices).toEqual([{ kind: 'ended', userId: 'u1', input: { paused: 3, held: holdResult } }])
    })

    it('does not run it twice when the same end syncs again', async () => {
      userDoc = payer()
      await syncProSubscription(subscription('canceled'))
      await syncProSubscription(subscription('canceled'))
      expect(holds).toHaveLength(1)
      expect(cancelNotices).toHaveLength(1)
    })

    it('moves nothing for a cancellation taken back: the plan stays live', async () => {
      userDoc = payer()
      await syncProSubscription(subscription('active'))
      expect(userDoc.proCancelAtPeriodEnd).toBe(false)
      await syncProSubscription(subscription('active'))
      expect(holds).toHaveLength(0)
      expect(userDoc).not.toHaveProperty('proPlanEndedAt')
    })

    it('moves nothing while the cancellation waits for the period end', async () => {
      userDoc = payer({ proCancelAtPeriodEnd: false })
      await syncProSubscription({ ...(subscription('active') as object), cancel_at_period_end: true } as never)
      expect(holds).toHaveLength(0)
    })

    it('leaves the queue of a plan that ended because a payment failed', async () => {
      userDoc = payer({ proStatus: 'past_due', proCancelAtPeriodEnd: false })
      await syncProSubscription({
        ...(subscription('unpaid') as object),
        cancellation_details: { reason: 'payment_failed' },
      } as never)
      expect(holds).toHaveLength(0)
      expect(userDoc).not.toHaveProperty('proPlanEndedAt')
    })

    it('leaves a comp\'s queue: a comp never drops to Free', async () => {
      userDoc = payer({ accountAllowance: null })
      await syncProSubscription(subscription('canceled'))
      expect(holds).toHaveLength(0)
    })
  })
})

describe('changePaidPlan', () => {
  it('moves Pro up to Business on the same interval, restoring paused accounts', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder', proInterval: 'year' }
    liveSubscription = {
      id: 'sub_1',
      items: { data: [{ id: 'si_plan', price: { id: 'price_builder_y' } }] },
    }
    seed(3)
    accounts.push({ id: 'p1', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(9_000) })
    await changePaidPlan('u1', userDoc, 'business')
    expect(subscriptionUpdates[0]).toMatchObject({
      items: [{ id: 'si_plan', price: 'price_business_y' }],
      proration_behavior: 'always_invoice',
      // A declined card must leave the plan as it was, not past due on Business.
      payment_behavior: 'error_if_incomplete',
    })
    expect(userDoc.proPlan).toBe('business')
    expect(accounts.find((a) => a.id === 'p1')!.billingState).toBe('billable')
    expect(events).toContain('plan_changed')
  })

  it('moves Business down to Pro, dropping a retired extras item and pausing above 5', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
    liveSubscription = {
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_business_m' } },
          { id: 'si_extra', price: { id: 'price_extra_m' }, quantity: 2 },
        ],
      },
    }
    seed(12)
    jest.spyOn(console, 'warn').mockImplementationOnce(() => {})
    await changePaidPlan('u1', userDoc, 'builder')
    // Nothing moves today: Business runs to the renewal, then Pro, no credit.
    expect(subscriptionUpdates).toHaveLength(0)
    expect(scheduleUpdates[0]).toMatchObject({
      end_behavior: 'release',
      phases: [
        { end_date: PERIOD_END, proration_behavior: 'none' },
        { items: [{ price: 'price_builder_m', quantity: 1 }], duration: { interval: 'month', interval_count: 1 }, proration_behavior: 'none' },
      ],
    })
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
    expect(events).toContain('plan_changed')
  })

  it('mirrors the waiting downgrade, and an upgrade drops it before charging', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      status: 'active',
      metadata: { flow: 'pro_plan', firebase_uid: 'u1' },
      items: { data: [{ id: 'si_plan', price: { id: 'price_scale_m' }, current_period_end: PERIOD_END }] },
    }
    await changePaidPlan('u1', userDoc, 'business')
    expect(userDoc).toMatchObject({ proPlan: 'scale', proScheduledPlan: 'business', proScheduledInterval: 'month' })

    await changePaidPlan('u1', userDoc, 'agency')
    expect(scheduleReleases).toBe(1)
    expect(subscriptionUpdates[0]).toMatchObject({ proration_behavior: 'always_invoice' })
    expect(userDoc.proPlan).toBe('agency')
    expect(userDoc.proScheduledPlan).toBe('__delete__')
  })

  it('waits for the renewal to move yearly to monthly', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proInterval: 'year' }
    liveSubscription = { id: 'sub_1', items: { data: [{ id: 'si_plan', price: { id: 'price_business_y' } }] } }
    await changePaidPlan('u1', userDoc, 'business', 'month')
    expect(subscriptionUpdates).toHaveLength(0)
    expect((scheduleUpdates[0].phases as Array<Record<string, unknown>>)[1]).toMatchObject({
      items: [{ price: 'price_business_m', quantity: 1 }],
    })
  })
})

describe('changePaidPlan: Agency', () => {
  it('moves Business up to Agency, restoring the accounts paused above 10', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      items: { data: [{ id: 'si_plan', price: { id: 'price_business_m' } }] },
    }
    seed(10)
    accounts.push(
      { id: 'p1', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(9_000) },
      { id: 'p2', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(9_001) }
    )
    await changePaidPlan('u1', userDoc, 'agency')
    expect(subscriptionUpdates[0].items).toEqual([{ id: 'si_plan', price: 'price_agency_m' }])
    expect(userDoc.proPlan).toBe('agency')
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
  })

  it("drops an extras item left on Business's retired price when moving to Agency", async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_business_m' } },
          { id: 'si_extra', price: { id: 'price_extra_m' }, quantity: 2 },
        ],
      },
    }
    seed(12)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    await changePaidPlan('u1', userDoc, 'agency')
    expect(subscriptionUpdates[0].items).toEqual([
      { id: 'si_plan', price: 'price_agency_m' },
      { id: 'si_extra', deleted: true },
    ])
    warn.mockRestore()
  })

  it('moves Agency down to Pro, dropping the extras', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_agency_m' } },
          { id: 'si_extra', price: { id: 'price_agency_extra_m' }, quantity: 1 },
        ],
      },
    }
    seed(101)
    await changePaidPlan('u1', userDoc, 'builder')
    // The renewal phase has no extras line; the accounts pause when it starts.
    expect((scheduleUpdates[0].phases as Array<Record<string, unknown>>)[1].items).toEqual([
      { price: 'price_builder_m', quantity: 1 },
    ])
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
  })
})

describe('changePaidPlan: Scale', () => {
  it('moves Business up to Scale, restoring the accounts paused above 10', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proInterval: 'year' }
    liveSubscription = {
      id: 'sub_1',
      items: { data: [{ id: 'si_plan', price: { id: 'price_business_y' } }] },
    }
    seed(10)
    accounts.push(
      { id: 'p1', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(9_000) },
      { id: 'p2', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(9_001) }
    )
    await changePaidPlan('u1', userDoc, 'scale')
    expect(subscriptionUpdates[0].items).toEqual([{ id: 'si_plan', price: 'price_scale_y' }])
    expect(userDoc.proPlan).toBe('scale')
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
  })

  it('moves Scale up to Agency on the same interval', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      items: { data: [{ id: 'si_plan', price: { id: 'price_scale_m' } }] },
    }
    seed(30)
    accounts.push({ id: 'p1', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(9_000) })
    await changePaidPlan('u1', userDoc, 'agency')
    expect(subscriptionUpdates[0].items).toEqual([{ id: 'si_plan', price: 'price_agency_m' }])
    expect(userDoc.proPlan).toBe('agency')
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
  })

  it('moves Agency down to Scale, dropping the extras and pausing above 30', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_agency_m' } },
          { id: 'si_extra', price: { id: 'price_agency_extra_m' }, quantity: 1 },
        ],
      },
    }
    seed(101)
    await changePaidPlan('u1', userDoc, 'scale')
    const phases = scheduleUpdates[0].phases as Array<Record<string, unknown>>
    expect(phases[0].items).toEqual([
      { price: 'price_agency_m', quantity: 1 },
      { price: 'price_agency_extra_m', quantity: 1 },
    ])
    expect(phases[1].items).toEqual([{ price: 'price_scale_m', quantity: 1 }])
    expect(userDoc.proPlan).toBe('agency')
  })
})

describe('changePaidPlan: billing period', () => {
  it('moves monthly to yearly, taking the extra-account item with it', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_agency_m' } },
          { id: 'si_extra', price: { id: 'price_agency_extra_m' }, quantity: 1 },
        ],
      },
    }
    seed(51)
    await changePaidPlan('u1', userDoc, 'agency', 'year')
    expect(subscriptionUpdates[0].items).toEqual([
      { id: 'si_plan', price: 'price_agency_y' },
      { id: 'si_extra', price: 'price_agency_extra_y' },
    ])
    expect(userDoc.proInterval).toBe('year')
  })

  // Every item shares the interval: one left on Business's retired monthly
  // extra price would make Stripe refuse the move, so it is dropped.
  it('drops a retired Business extras item when Business moves to yearly', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proInterval: 'month' }
    liveSubscription = {
      id: 'sub_1',
      items: {
        data: [
          { id: 'si_plan', price: { id: 'price_business_m' } },
          { id: 'si_extra', price: { id: 'price_extra_m' }, quantity: 1 },
        ],
      },
    }
    seed(11)
    jest.spyOn(console, 'warn').mockImplementationOnce(() => {})
    await changePaidPlan('u1', userDoc, 'business', 'year')
    expect(subscriptionUpdates[0].items).toEqual([
      { id: 'si_plan', price: 'price_business_y' },
      { id: 'si_extra', deleted: true },
    ])
    expect(userDoc.proInterval).toBe('year')
  })
})

describe('setPaidPlanCancellation', () => {
  beforeEach(() => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }
    liveSubscription = { id: 'sub_1', items: { data: [{ id: 'si_plan', price: { id: 'price_builder_m' } }] } }
  })

  it('schedules the move to Free at period end, pausing nothing yet', async () => {
    seed(3)
    await setPaidPlanCancellation('u1', userDoc, true)
    expect(subscriptionUpdates[0]).toEqual({ cancel_at_period_end: true })
    expect(userDoc.proCancelAtPeriodEnd).toBe(true)
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(0)
    expect(events).toContain('plan_cancel_scheduled')
  })

  it('records the reason given on the event and on Stripe', async () => {
    await setPaidPlanCancellation('u1', userDoc, true, { reason: 'missing_feature', feedback: 'Needs Reddit' })
    expect(subscriptionUpdates).toEqual([
      { cancel_at_period_end: true },
      { cancellation_details: { feedback: 'missing_features', comment: 'Needs Reddit' } },
    ])
    expect(eventProps.find((e) => e.event === 'plan_cancel_scheduled')).toEqual({
      event: 'plan_cancel_scheduled',
      plan: 'builder',
      cancel_reason: 'missing_feature',
      cancel_feedback: 'Needs Reddit',
    })
    expect(userDoc.proCancelAtPeriodEnd).toBe(true)
  })

  it('cancels the same way when the question is skipped', async () => {
    await setPaidPlanCancellation('u1', userDoc, true)
    expect(subscriptionUpdates).toEqual([{ cancel_at_period_end: true }])
    expect(eventProps.find((e) => e.event === 'plan_cancel_scheduled')).toEqual({
      event: 'plan_cancel_scheduled',
      plan: 'builder',
      cancel_reason: 'skipped',
    })
    expect(userDoc.proCancelAtPeriodEnd).toBe(true)
  })

  it('still cancels when Stripe refuses the reason', async () => {
    refuseCancellationDetails = true
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    await setPaidPlanCancellation('u1', userDoc, true, { reason: 'too_expensive', feedback: null })
    expect(subscriptionUpdates).toEqual([{ cancel_at_period_end: true }])
    expect(userDoc.proCancelAtPeriodEnd).toBe(true)
    expect(eventProps.find((e) => e.event === 'plan_cancel_scheduled')).toMatchObject({ cancel_reason: 'too_expensive' })
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('takes it back', async () => {
    liveSubscription = { ...liveSubscription, cancel_at_period_end: true }
    await setPaidPlanCancellation('u1', { ...userDoc, proCancelAtPeriodEnd: true }, false)
    expect(subscriptionUpdates[0]).toEqual({ cancel_at_period_end: false })
    expect(userDoc.proCancelAtPeriodEnd).toBe(false)
    expect(events).toContain('plan_cancel_undone')
  })

  it('drops a waiting downgrade before the move to Free', async () => {
    liveSubscription = { ...liveSubscription, schedule: 'sub_sched_1' }
    await setPaidPlanCancellation('u1', userDoc, true)
    expect(scheduleReleases).toBe(1)
    expect(subscriptionUpdates[0]).toEqual({ cancel_at_period_end: true })
  })

  it('keeps the plan when a downgrade waits', async () => {
    liveSubscription = { ...liveSubscription, schedule: 'sub_sched_1' }
    await setPaidPlanCancellation('u1', { ...userDoc, proScheduledPlan: 'builder' }, false)
    expect(scheduleReleases).toBe(1)
    expect(subscriptionUpdates).toHaveLength(0)
  })
})

describe('refreshProSubscription', () => {
  const listed = (id: string, status: string, created: number, uid = 'u1', flow = 'pro_plan') => ({
    id,
    status,
    created,
    cancel_at_period_end: false,
    metadata: { flow, firebase_uid: uid },
    items: { data: [{ id: 'si', price: { id: 'price_builder_m' }, current_period_end: 1_900_000_000 }] },
  })

  it('mirrors a paid plan the webhook never delivered', async () => {
    userDoc = { stripeCustomerId: 'cus_1' }
    listedSubscriptions = [listed('sub_live', 'active', 2)]
    expect(await refreshProSubscription('u1')).toEqual({ found: true, live: true })
    expect(userDoc).toMatchObject({ proSubscriptionId: 'sub_live', proStatus: 'active', proPlan: 'builder' })
  })

  it("finds a first plan by the account's email, before any customer is stored", async () => {
    // Checkout made the customer from the email; nothing has recorded it yet.
    userDoc = { email: 'a@example.test' }
    customersByEmail = { 'a@example.test': ['cus_a', 'cus_b'] }
    listedSubscriptions = [
      { ...listed('sub_first', 'active', 2), customer: 'cus_a' },
      { ...listed('sub_second', 'active', 3), customer: 'cus_b' },
      { ...listed('sub_someone_else', 'active', 4, 'u2'), customer: 'cus_b' },
    ]
    expect(await refreshProSubscription('u1')).toEqual({ found: true, live: true })
    expect(userDoc).toMatchObject({ proSubscriptionId: 'sub_second', stripeCustomerId: 'cus_b', proPlan: 'builder' })
  })

  it('asks by email only when no customer is stored', async () => {
    userDoc = { stripeCustomerId: 'cus_1', email: 'a@example.test' }
    listedSubscriptions = [listed('sub_live', 'active', 2)]
    await refreshProSubscription('u1')
    expect(customerLists).toHaveLength(0)
  })

  it('says a plan that never completed is not live', async () => {
    userDoc = { stripeCustomerId: 'cus_1' }
    listedSubscriptions = [listed('sub_unpaid', 'incomplete', 2)]
    expect(await refreshProSubscription('u1')).toEqual({ found: true, live: false })
  })

  it("prefers the live one, and ignores other flows and other users' subscriptions", async () => {
    userDoc = { stripeCustomerId: 'cus_1' }
    listedSubscriptions = [
      listed('sub_unpaid', 'incomplete', 9),
      listed('sub_other_user', 'active', 8, 'u2'),
      listed('sub_accounts', 'active', 7, 'u1', 'account_billing'),
      listed('sub_live', 'active', 3),
    ]
    await refreshProSubscription('u1')
    expect(userDoc.proSubscriptionId).toBe('sub_live')
  })

  it('does nothing without a Stripe customer or a plan subscription', async () => {
    expect(await refreshProSubscription('u1')).toEqual({ found: false, live: false })
    userDoc = { email: 'nobody@example.test' }
    expect(await refreshProSubscription('u1')).toEqual({ found: false, live: false })
    userDoc = { stripeCustomerId: 'cus_1' }
    listedSubscriptions = [listed('sub_accounts', 'active', 1, 'u1', 'account_billing')]
    expect(await refreshProSubscription('u1')).toEqual({ found: false, live: false })
    expect(userUpdates).toHaveLength(0)
  })
})

describe('previewPaidPlanChange', () => {
  it("asks Stripe for the same item changes the switch would make, and changes nothing", async () => {
    liveSubscription = {
      id: 'sub_1',
      customer: 'cus_1',
      items: { data: [{ id: 'si_plan', price: { id: 'price_builder_m' } }] },
    }
    const result = await previewPaidPlanChange(
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
      'business',
      'month'
    )
    expect(result).toEqual({ amountDue: 1691, currency: 'usd', startsAt: null })
    expect(previewCalls.at(-1)).toMatchObject({
      customer: 'cus_1',
      subscription: 'sub_1',
      subscription_details: {
        items: [{ id: 'si_plan', price: 'price_business_m' }],
        // The invoice raised now, not the next one with queued prorations.
        proration_behavior: 'always_invoice',
      },
    })
    expect(subscriptionUpdates).toHaveLength(0)
  })
})

describe('previewPaidPlanChange amounts', () => {
  const user = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }
  beforeEach(() => {
    liveSubscription = {
      id: 'sub_1',
      customer: 'cus_1',
      items: { data: [{ id: 'si_plan', price: { id: 'price_builder_m' } }] },
    }
  })

  it('quotes what the card pays after a credit already on the balance', async () => {
    // Seen on a local run: total 15609, a 1694 credit, so the card paid 13915.
    previewInvoice = { amount_due: 13915, total: 15609, currency: 'usd' }
    expect((await previewPaidPlanChange(user, 'builder', 'year')).amountDue).toBe(13915)
  })

  it('quotes a move down as nothing today, from the renewal', async () => {
    liveSubscription = {
      id: 'sub_1',
      customer: 'cus_1',
      currency: 'usd',
      items: { data: [{ id: 'si_plan', price: { id: 'price_business_y' }, current_period_end: PERIOD_END }] },
    }
    const calls = previewCalls.length
    expect(await previewPaidPlanChange(user, 'business', 'month')).toEqual({
      amountDue: 0,
      currency: 'usd',
      startsAt: new Date(PERIOD_END * 1000).toISOString(),
    })
    expect(previewCalls).toHaveLength(calls)
  })
})

describe('subscriptionAmountCents', () => {
  const sub = (discounts: unknown[] = [], extras = 0) =>
    ({
      id: 'sub_1',
      discounts,
      items: {
        data: [
          { price: { unit_amount: 1500 }, quantity: 1 },
          ...(extras ? [{ price: { unit_amount: 300 }, quantity: extras }] : []),
        ],
      },
    }) as never

  it('is the list price with extras when nothing is discounted', async () => {
    expect(await subscriptionAmountCents(sub([], 2))).toBe(2100)
  })

  it('takes a kept-price coupon off, whether the discount comes as an object or an id', async () => {
    expect(await subscriptionAmountCents(sub([{ source: { coupon: 'grandfathered-pro-500' } }]))).toBe(500)
    liveSubscription = { id: 'sub_1', discounts: [{ coupon: coupons['grandfathered-pro-500'] }] }
    expect(await subscriptionAmountCents(sub(['di_1']))).toBe(500)
  })

  it('applies a percentage off', async () => {
    expect(await subscriptionAmountCents(sub([{ source: { coupon: 'half' } }]))).toBe(750)
  })
})

describe('createProCheckoutSession: the launch offer', () => {
  // Invented values: the real schedule is server configuration (LAUNCH_OFFER).
  const CONFIG = JSON.stringify({
    couponId: 'test-launch-coupon',
    percentOff: 35,
    startsAt: '2031-04-02T09:00:00Z',
    endsAt: '2031-04-05T09:00:00Z',
  })
  const inside = Date.parse('2031-04-02T09:00:00Z') + DAY
  const start = (interval: 'month' | 'year') =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval })
  afterEach(() => {
    delete process.env.LAUNCH_OFFER
    jest.useRealTimers()
  })

  it('without the setting, a yearly checkout in the window is at list price', async () => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    userDoc = {}
    await start('year')
    expect(checkoutCalls[0].discounts).toBeUndefined()
    expect(checkoutCalls[0].allow_promotion_codes).toBe(true)
  })

  it('with it, a yearly checkout in the window takes its coupon; monthly does not', async () => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    process.env.LAUNCH_OFFER = CONFIG
    userDoc = {}
    await start('year')
    await start('month')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'test-launch-coupon' }])
    expect(checkoutCalls[1].discounts).toBeUndefined()
  })

  it('with its coupon missing in Stripe, or no longer redeemable, a yearly checkout opens at list price', async () => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    process.env.LAUNCH_OFFER = CONFIG
    userDoc = {}
    const coupon = coupons['test-launch-coupon']
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      delete coupons['test-launch-coupon']
      const opened = await start('year')
      expect(opened.url).toBe('https://checkout.stripe.test/cs_1')
      coupons['test-launch-coupon'] = { ...coupon, valid: false }
      await start('year')
    } finally {
      coupons['test-launch-coupon'] = coupon
      error.mockRestore()
      warn.mockRestore()
    }
    for (const call of checkoutCalls) {
      expect(call.discounts).toBeUndefined()
      expect(call.allow_promotion_codes).toBe(true)
    }
    const started = eventProps.filter((p) => p.event === 'pro_checkout_started')
    expect(started.map((p) => p.launch_offer)).toEqual([false, false])
  })

  it('a coupon Stripe refuses when the session is created opens it again at list price', async () => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    process.env.LAUNCH_OFFER = CONFIG
    userDoc = {}
    refuseDiscounts = true
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const opened = await start('year')
      expect(opened.url).toBe('https://checkout.stripe.test/cs_1')
    } finally {
      refuseDiscounts = false
      error.mockRestore()
    }
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([[{ coupon: 'test-launch-coupon' }], undefined])
    expect(checkoutCalls[1].allow_promotion_codes).toBe(true)
    expect(eventProps.find((p) => p.event === 'pro_checkout_started')?.launch_offer).toBe(false)
  })

  it('any other refusal at session creation still fails the checkout', async () => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    process.env.LAUNCH_OFFER = CONFIG
    userDoc = {}
    refuseDiscounts = { type: 'StripeInvalidRequestError', param: 'line_items[0][price]' }
    try {
      await expect(start('year')).rejects.toMatchObject({ param: 'line_items[0][price]' })
    } finally {
      refuseDiscounts = false
    }
    expect(checkoutCalls).toHaveLength(1)
  })
})

describe('createProCheckoutSession: the trial first-month offer', () => {
  // The coupon id comes from the stand-in price file above (`trialOffer`); its percentage from the coupon.
  const trialEndsAt = Date.parse('2031-03-01T12:00:00Z')
  const HOUR = 3_600_000
  const opens = trialEndsAt - 48 * HOUR
  const closes = trialEndsAt + 48 * HOUR
  const inside = trialEndsAt - DAY
  const start = (interval: 'month' | 'year', plan: 'builder' | 'business' | 'scale' = 'builder', campaign?: string) =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan, interval, campaign })
  const blackFriday = PLANS.blackFridayOffer.enabled
  beforeEach(() => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    PLANS.blackFridayOffer.enabled = false
    resetTrialOfferCouponCache()
    existingCustomer = null
    userDoc = { proTrialEndsAt: at(trialEndsAt) }
  })
  afterEach(() => {
    PLANS.blackFridayOffer.enabled = blackFriday
    jest.useRealTimers()
  })

  it('a monthly Pro or Business checkout in the window takes the coupon, tagged on the subscription and the event', async () => {
    await start('month')
    await start('month', 'business')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'test-trial-end-coupon' }])
    expect(checkoutCalls[0].allow_promotion_codes).toBeUndefined()
    expect(checkoutCalls[1].discounts).toEqual([{ coupon: 'test-trial-end-coupon' }])
    expect((checkoutCalls[0].subscription_data as { metadata: Record<string, string> }).metadata.offer).toBe('trial_end_monthly')
    const started = eventProps.filter((p) => p.event === 'pro_checkout_started')
    expect(started.map((p) => p.offer)).toEqual(['trial_end_monthly', 'trial_end_monthly'])
  })

  it('monthly vs yearly: a yearly checkout never takes the monthly coupon, and both count as a click on the offer', async () => {
    // The first year off switched off, so the yearly checkout is at list price.
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ enabled: false })
    try {
      await start('month', 'builder', 'pro-trial-ending')
      await start('year')
    } finally {
      delete process.env.TRIAL_END_YEARLY_OFFER
    }
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'test-trial-end-coupon' }])
    expect(checkoutCalls[1].discounts).toBeUndefined()
    expect((checkoutCalls[1].subscription_data as { metadata: Record<string, string> }).metadata.offer).toBeUndefined()
    const clicks = eventProps.filter((p) => p.event === 'trial_offer_clicked')
    expect(clicks).toEqual([
      expect.objectContaining({ plan: 'monthly', discounted: true, placement: 'email', campaign: 'pro-trial-ending' }),
      expect.objectContaining({ plan: 'yearly', discounted: false, placement: 'app' }),
    ])
  })

  it("a link from an AI keeps its placement on the click, over the visit's campaign", async () => {
    await createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval: 'month', placement: 'mcp' })
    await createProCheckoutSession({
      userId: 'u1',
      userEmail: 'u1@example.com',
      plan: 'builder',
      interval: 'month',
      placement: 'mcp',
      campaign: 'pro-trial-ending',
    })
    const clicks = eventProps.filter((p) => p.event === 'trial_offer_clicked')
    expect(clicks.map((p) => p.placement)).toEqual(['mcp', 'mcp'])
  })

  it('a yearly checkout keeps its own offer while the monthly one is open', async () => {
    process.env.LAUNCH_OFFER = JSON.stringify({
      couponId: 'test-launch-coupon',
      percentOff: 35,
      startsAt: new Date(inside - DAY).toISOString(),
      endsAt: new Date(inside + DAY).toISOString(),
    })
    try {
      await start('year')
      await start('month')
    } finally {
      delete process.env.LAUNCH_OFFER
    }
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'test-launch-coupon' }])
    expect(checkoutCalls[1].discounts).toEqual([{ coupon: 'test-trial-end-coupon' }])
  })

  it('a plan above Business is at list price', async () => {
    await start('month', 'scale')
    expect(checkoutCalls[0].discounts).toBeUndefined()
  })

  it('window edges at checkout time: open from 2 days before the end, through its last minute, closed at the deadline', async () => {
    jest.setSystemTime(opens - 60_000)
    await start('month')
    jest.setSystemTime(opens)
    await start('month')
    jest.setSystemTime(closes - 60_000)
    await start('month')
    jest.setSystemTime(closes)
    await start('month')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([
      undefined,
      [{ coupon: 'test-trial-end-coupon' }],
      [{ coupon: 'test-trial-end-coupon' }],
      undefined,
    ])
  })

  it('applies whether or not the trial published anything (no post count is read)', async () => {
    publishedPosts = {}
    await start('month')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'test-trial-end-coupon' }])
  })

  it('with the coupon gone in Stripe, nothing changes', async () => {
    const coupon = coupons['test-trial-end-coupon']
    delete coupons['test-trial-end-coupon']
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await start('month')
    } finally {
      coupons['test-trial-end-coupon'] = coupon
      warn.mockRestore()
    }
    for (const call of checkoutCalls) {
      expect(call.discounts).toBeUndefined()
      expect(call.allow_promotion_codes).toBe(true)
    }
    expect(eventProps.some((p) => p.event === 'trial_offer_clicked')).toBe(false)
  })

  it('a second use is refused: once redeemed, or for someone who has paid before', async () => {
    userDoc = { proTrialEndsAt: at(trialEndsAt), trialOfferRedeemedAt: at(inside - HOUR) }
    await start('month')
    userDoc = { proTrialEndsAt: at(trialEndsAt), proSubscriptionId: 'sub_old', proStatus: 'canceled' }
    await start('month')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([undefined, undefined])
  })

  it('a personal monthly offer wins', async () => {
    userDoc = { proTrialEndsAt: at(trialEndsAt), personalOffer: { couponId: 'half-first-month', endsAt: at(inside + DAY) } }
    await start('month')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'half-first-month' }])
    expect(eventProps.find((p) => p.event === 'pro_checkout_started')?.offer).toBeUndefined()
  })

  it('the subscription going live records the redemption once, with trial_offer_redeemed', async () => {
    jest.useRealTimers()
    const subscription = {
      id: 'sub_1',
      status: 'active',
      currency: 'usd',
      metadata: { flow: 'pro_plan', firebase_uid: 'u1', offer: 'trial_end_monthly' },
      items: { data: [{ price: { id: 'price_builder_m' }, current_period_end: 1_900_000_000 }] },
    }
    await syncProSubscription(subscription as never)
    expect(eventProps.find((p) => p.event === 'pro_subscribed')?.offer).toBe('trial_end_monthly')
    expect(eventProps.filter((p) => p.event === 'trial_offer_redeemed')).toEqual([
      expect.objectContaining({ plan: 'monthly', plan_tier: 'builder' }),
    ])
    const recorded = userUpdates.filter((u) => 'trialOfferRedeemedAt' in u).length
    expect(recorded).toBe(1)
    // A later sync of the same subscription records nothing again.
    await syncProSubscription(subscription as never)
    expect(userUpdates.filter((u) => 'trialOfferRedeemedAt' in u).length).toBe(recorded)
    expect(eventProps.filter((p) => p.event === 'trial_offer_redeemed')).toHaveLength(1)
  })
})

describe('createProCheckoutSession: the trial-end first year off (TRIAL_END_YEARLY_OFFER)', () => {
  // Invented coupon: the real one is runtime configuration.
  const trialEndsAt = Date.parse('2031-03-01T12:00:00Z')
  const HOUR = 3_600_000
  const inside = trialEndsAt - DAY
  const start = (interval: 'month' | 'year', plan: 'builder' | 'business' | 'scale' = 'builder') =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan, interval })
  const blackFriday = PLANS.blackFridayOffer.enabled
  beforeEach(() => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    PLANS.blackFridayOffer.enabled = false
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ couponId: 'test-trial-yearly-coupon' })
    resetTrialOfferCouponCache()
    existingCustomer = null
    publishedPosts = {}
    userDoc = { proTrialEndsAt: at(trialEndsAt) }
  })
  afterEach(() => {
    PLANS.blackFridayOffer.enabled = blackFriday
    delete process.env.TRIAL_END_YEARLY_OFFER
    jest.useRealTimers()
  })

  it('monthly takes the first month off, yearly the first year off: each its own coupon, tag and event', async () => {
    await start('month')
    await start('year')
    await start('year', 'scale')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([
      [{ coupon: 'test-trial-end-coupon' }],
      [{ coupon: 'test-trial-yearly-coupon' }],
      [{ coupon: 'test-trial-yearly-coupon' }],
    ])
    expect(checkoutCalls.map((c) => (c.line_items as Array<{ price: string }>)[0].price)).toEqual([
      'price_builder_m',
      'price_builder_y',
      'price_scale_y',
    ])
    const tags = checkoutCalls.map((c) => (c.subscription_data as { metadata: Record<string, string> }).metadata.offer)
    expect(tags).toEqual(['trial_end_monthly', 'trial_end_yearly', 'trial_end_yearly'])
    expect(eventProps.filter((p) => p.event === 'pro_checkout_started').map((p) => p.offer)).toEqual([
      'trial_end_monthly',
      'trial_end_yearly',
      'trial_end_yearly',
    ])
    expect(eventProps.filter((p) => p.event === 'trial_offer_clicked')).toEqual([
      expect.objectContaining({ plan: 'monthly', discounted: true, offer: 'trial_end_monthly' }),
      expect.objectContaining({ plan: 'yearly', discounted: true, offer: 'trial_end_yearly' }),
      expect.objectContaining({ plan: 'yearly', discounted: true, offer: 'trial_end_yearly', plan_tier: 'scale' }),
    ])
  })

  it("without the setting, a yearly checkout takes the config's coupon (the launch offer's terms)", async () => {
    delete process.env.TRIAL_END_YEARLY_OFFER
    await start('year')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: PLANS.trialEndYearlyOffer.couponId }])
    expect((checkoutCalls[0].subscription_data as { metadata: Record<string, string> }).metadata.offer).toBe('trial_end_yearly')
  })

  it('switched off, or outside the window, a yearly checkout is at list price', async () => {
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ couponId: 'test-trial-yearly-coupon', enabled: false })
    await start('year')
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ couponId: 'test-trial-yearly-coupon' })
    jest.setSystemTime(trialEndsAt + 48 * HOUR)
    await start('year')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([undefined, undefined])
    const clicks = eventProps.filter((p) => p.event === 'trial_offer_clicked')
    expect(clicks).toEqual([expect.objectContaining({ plan: 'yearly', discounted: false })])
    expect(clicks[0].offer).toBeUndefined()
  })

  it('a launch offer or a personal yearly offer wins over it', async () => {
    process.env.LAUNCH_OFFER = JSON.stringify({
      couponId: 'test-launch-coupon',
      percentOff: 35,
      startsAt: new Date(inside - DAY).toISOString(),
      endsAt: new Date(inside + DAY).toISOString(),
    })
    try {
      await start('year')
    } finally {
      delete process.env.LAUNCH_OFFER
    }
    userDoc = {
      proTrialEndsAt: at(trialEndsAt),
      personalOffer: { couponId: 'half-first-month', endsAt: at(inside + DAY), interval: 'year' },
    }
    await start('year')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([[{ coupon: 'test-launch-coupon' }], [{ coupon: 'half-first-month' }]])
    expect(eventProps.filter((p) => p.event === 'pro_checkout_started').map((p) => p.offer)).toEqual([undefined, undefined])
  })

  it('once either offer was redeemed, neither applies', async () => {
    userDoc = { proTrialEndsAt: at(trialEndsAt), trialOfferRedeemedAt: at(inside - HOUR) }
    await start('year')
    await start('month')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([undefined, undefined])
  })

  it('the yearly subscription going live records the one redemption, with its offer', async () => {
    jest.useRealTimers()
    const subscription = {
      id: 'sub_1',
      status: 'active',
      currency: 'usd',
      metadata: { flow: 'pro_plan', firebase_uid: 'u1', offer: 'trial_end_yearly' },
      items: { data: [{ price: { id: 'price_builder_y' }, current_period_end: 1_900_000_000 }] },
    }
    await syncProSubscription(subscription as never)
    expect(eventProps.find((p) => p.event === 'pro_subscribed')?.offer).toBe('trial_end_yearly')
    expect(eventProps.filter((p) => p.event === 'trial_offer_redeemed')).toEqual([
      expect.objectContaining({ offer: 'trial_end_yearly', plan: 'yearly', plan_tier: 'builder' }),
    ])
    expect(userUpdates.filter((u) => 'trialOfferRedeemedAt' in u)).toHaveLength(1)
  })
})

describe('createProCheckoutSession: the Black Friday offer', () => {
  const inside = Date.parse(PLANS.blackFridayOffer.startsAt) + DAY
  const after = Date.parse(PLANS.blackFridayOffer.endsAt) + 1
  const start = (interval: 'month' | 'year') =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval })
  afterEach(() => {
    jest.useRealTimers()
  })

  it('inside the window, a yearly checkout takes the coupon; monthly does not', async () => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    userDoc = {}
    await start('year')
    await start('month')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: PLANS.blackFridayOffer.couponId }])
    expect(checkoutCalls[1].discounts).toBeUndefined()
  })

  it('after the window, a yearly checkout is at list price', async () => {
    jest.useFakeTimers({ now: after, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    userDoc = {}
    await start('year')
    expect(checkoutCalls[0].discounts).toBeUndefined()
    expect(checkoutCalls[0].allow_promotion_codes).toBe(true)
  })
})

describe('createProCheckoutSession: a personal offer on the account', () => {
  // These test the account's own offers; the public Black Friday window
  // (23-30 Nov) would otherwise put its coupon on every yearly checkout run then.
  const blackFriday = PLANS.blackFridayOffer.enabled
  beforeEach(() => {
    PLANS.blackFridayOffer.enabled = false
  })
  afterEach(() => {
    PLANS.blackFridayOffer.enabled = blackFriday
  })
  const start = (interval: 'month' | 'year', promoCode?: string) =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval, promoCode })
  const offer = (over: Record<string, unknown> = {}) => ({
    couponId: 'half-first-month',
    endsAt: new Date(Date.now() + 5 * DAY),
    ...over,
  })

  it('takes its coupon off a monthly checkout, with no code field', async () => {
    userDoc = { personalOffer: offer() }
    await start('month')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'half-first-month' }])
    expect(checkoutCalls[0].allow_promotion_codes).toBeUndefined()
  })

  it('beats a promotion code from the link', async () => {
    userDoc = { personalOffer: offer() }
    await start('month', 'HALFFIRST')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'half-first-month' }])
  })

  it('leaves a yearly checkout alone unless the offer says yearly', async () => {
    userDoc = { personalOffer: offer() }
    await start('year')
    expect(checkoutCalls[0].discounts).toBeUndefined()
  })

  it('an ended offer, or a coupon Stripe no longer redeems, is list price', async () => {
    userDoc = { personalOffer: offer({ endsAt: new Date(Date.now() - DAY) }) }
    await start('month')
    userDoc = { personalOffer: offer({ couponId: 'spent' }) }
    await start('month')
    userDoc = { personalOffer: offer({ couponId: 'missing' }) }
    await start('month')
    for (const call of checkoutCalls) {
      expect(call.discounts).toBeUndefined()
      expect(call.allow_promotion_codes).toBe(true)
    }
  })

  it('belongs to that account only', async () => {
    userDoc = {}
    await start('month')
    expect(checkoutCalls[0].discounts).toBeUndefined()
  })
})

describe('createProCheckoutSession: a promotion code from a personal link', () => {
  const start = (interval: 'month' | 'year', promoCode?: string) =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval, promoCode })

  it('puts an active code on, so the buyer types nothing', async () => {
    await start('month', 'HALFFIRST')
    expect(checkoutCalls[0].discounts).toEqual([{ promotion_code: 'promo_1' }])
    expect(checkoutCalls[0].allow_promotion_codes).toBeUndefined()
  })

  it('an unknown or spent code leaves the code field, at list price', async () => {
    await start('month', 'NOPE')
    expect(checkoutCalls[0].discounts).toBeUndefined()
    expect(checkoutCalls[0].allow_promotion_codes).toBe(true)
  })

  it('the founding offer wins on a yearly checkout', async () => {
    userDoc = { foundingOfferEndsAt: new Date(Date.now() + 5 * DAY) }
    await start('year', 'HALFFIRST')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'founding-50-first-year' }])
  })
})

describe('createProCheckoutSession: the founding offer', () => {
  // These test the account's own offers; the public Black Friday window
  // (23-30 Nov) would otherwise put its coupon on every yearly checkout run then.
  const blackFriday = PLANS.blackFridayOffer.enabled
  beforeEach(() => {
    PLANS.blackFridayOffer.enabled = false
  })
  afterEach(() => {
    PLANS.blackFridayOffer.enabled = blackFriday
  })
  const start = (interval: 'month' | 'year') =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval })

  it('takes the coupon off a yearly checkout while the offer runs, with no code field', async () => {
    userDoc = { foundingOfferEndsAt: new Date(Date.now() + 5 * DAY) }
    await start('year')
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'founding-50-first-year' }])
    expect(checkoutCalls[0].allow_promotion_codes).toBeUndefined()
  })

  it("shows every checkout in the buyer's currency, with USD a click away", async () => {
    await start('month')
    expect(checkoutCalls[0].adaptive_pricing).toEqual({ enabled: true })
  })

  it('leaves a monthly checkout at list price, promotion codes allowed', async () => {
    userDoc = { foundingOfferEndsAt: new Date(Date.now() + 5 * DAY) }
    await start('month')
    expect(checkoutCalls[0].discounts).toBeUndefined()
    expect(checkoutCalls[0].allow_promotion_codes).toBe(true)
  })

  it('takes the coupon off a yearly Agency checkout too', async () => {
    userDoc = { foundingOfferEndsAt: new Date(Date.now() + 5 * DAY) }
    await createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'agency', interval: 'year' })
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'founding-50-first-year' }])
  })

  it('takes the coupon off a yearly Scale checkout, at the Scale yearly price', async () => {
    userDoc = { foundingOfferEndsAt: new Date(Date.now() + 5 * DAY) }
    await createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'scale', interval: 'year' })
    expect(checkoutCalls[0].line_items).toEqual([{ price: 'price_scale_y', quantity: 1 }])
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: 'founding-50-first-year' }])
  })

  it('gives nothing once the offer has ended, or to anyone never offered it', async () => {
    userDoc = { foundingOfferEndsAt: new Date(Date.now() - DAY) }
    await start('year')
    userDoc = {}
    await start('year')
    for (const call of checkoutCalls) {
      expect(call.discounts).toBeUndefined()
      expect(call.allow_promotion_codes).toBe(true)
    }
  })
})

describe('createProCheckoutSession: extra accounts', () => {
  const start = (plan: 'builder' | 'business' | 'scale' | 'agency') =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan, interval: 'month' })

  it("bills Agency's extras above 100 at Agency's own price", async () => {
    seed(102)
    await start('agency')
    expect(checkoutCalls[0].line_items).toEqual([
      { price: 'price_agency_m', quantity: 1 },
      { price: 'price_agency_extra_m', quantity: 2 },
    ])
  })

  // Business sells no extras since 2026-10-28: above 10 the answer is Agency.
  it('adds no extra-account line for Business above 10', async () => {
    seed(12)
    await start('business')
    expect(checkoutCalls[0].line_items).toEqual([{ price: 'price_business_m', quantity: 1 }])
  })

  it('checks Scale out at its own price, with no extra-account line above 30', async () => {
    seed(34)
    await start('scale')
    expect(checkoutCalls[0].line_items).toEqual([{ price: 'price_scale_m', quantity: 1 }])
    expect(checkoutCalls[0].mode).toBe('subscription')
  })

  it('adds no extras inside the plan, nor on Pro, Business or Scale', async () => {
    seed(12)
    await start('agency')
    await start('builder')
    await start('business')
    await start('scale')
    for (const call of checkoutCalls) expect(call.line_items).toHaveLength(1)
  })
})

/**
 * A payer kept on their old price (the plans migration's `--keep-price`) is on
 * Pro monthly with a forever `grandfathered-pro-<cents>` amount off, and has
 * the founding offer like everyone moved. Switching to yearly must take the
 * offer and drop the grandfathered coupon; any other switch drops it too.
 */
describe('changePaidPlan: a kept price and the founding offer', () => {
  const grandfathered = { id: 'di_gf', source: { coupon: 'grandfathered-pro-1500' } }
  const keptSubscription = (discounts: unknown[] = [grandfathered]) => ({
    id: 'sub_1',
    customer: 'cus_1',
    discounts,
    items: { data: [{ id: 'si_plan', price: { id: 'price_builder_m', unit_amount: 1900 }, quantity: 1 }] },
  })
  const kept = (offerEndsAt: number | null) => ({
    proSubscriptionId: 'sub_1',
    proStatus: 'active',
    proPlan: 'builder',
    proInterval: 'month',
    proAmountCents: 1500,
    ...(offerEndsAt !== null ? { foundingOfferEndsAt: new Date(offerEndsAt) } : {}),
  })

  it('moving to yearly inside the offer swaps the grandfathered coupon for the founding one', async () => {
    userDoc = kept(Date.now() + 10 * DAY)
    liveSubscription = keptSubscription()
    seed(5)
    await changePaidPlan('u1', userDoc, 'builder', 'year')
    expect(subscriptionUpdates[0].items).toEqual([{ id: 'si_plan', price: 'price_builder_y' }])
    expect(subscriptionUpdates[0].discounts).toEqual([{ coupon: PLANS.foundingOffer.couponId }])
    // A live yearly plan spends the offer, so it cannot be taken twice.
    expect(userUpdates.at(-1)).toMatchObject({ proInterval: 'year', foundingOfferEndsAt: '__delete__' })
  })

  it('takes the offer on a yearly move to another plan too', async () => {
    userDoc = kept(Date.now() + 10 * DAY)
    liveSubscription = keptSubscription()
    await changePaidPlan('u1', userDoc, 'business', 'year')
    expect(subscriptionUpdates[0].discounts).toEqual([{ coupon: PLANS.foundingOffer.couponId }])
  })

  it('drops the grandfathered coupon on a monthly move to another plan', async () => {
    userDoc = kept(Date.now() + 10 * DAY)
    liveSubscription = keptSubscription()
    await changePaidPlan('u1', userDoc, 'business')
    expect(subscriptionUpdates[0].items).toEqual([{ id: 'si_plan', price: 'price_business_m' }])
    expect(subscriptionUpdates[0].discounts).toBe('')
  })

  it('drops it on a move to yearly once the offer has ended, with no founding coupon', async () => {
    userDoc = kept(Date.now() - DAY)
    liveSubscription = keptSubscription()
    await changePaidPlan('u1', userDoc, 'builder', 'year')
    expect(subscriptionUpdates[0].discounts).toBe('')
  })

  it('keeps any other discount when it drops the grandfathered one', async () => {
    userDoc = kept(null)
    liveSubscription = keptSubscription([grandfathered, { id: 'di_promo', source: { coupon: 'half' } }])
    await changePaidPlan('u1', userDoc, 'scale')
    expect(subscriptionUpdates[0].discounts).toEqual([{ discount: 'di_promo' }])
  })

  it('leaves the discounts alone on a subscription without a grandfathered coupon or the offer', async () => {
    userDoc = kept(null)
    liveSubscription = keptSubscription([{ id: 'di_promo', source: { coupon: 'half' } }])
    await changePaidPlan('u1', userDoc, 'business')
    expect(subscriptionUpdates[0]).not.toHaveProperty('discounts')
  })

  it('keeps the grandfathered coupon while the plan and period stay Pro monthly', () => {
    const sub = keptSubscription() as unknown as Parameters<typeof planChangeDiscounts>[0]
    expect(planChangeDiscounts(sub, kept(Date.now() + DAY), 'builder', 'month')).toBeUndefined()
  })

  it('never gives the founding coupon to a yearly payer moving between yearly plans', () => {
    const sub = {
      ...keptSubscription([]),
      items: { data: [{ id: 'si_plan', price: { id: 'price_builder_y' } }] },
    } as unknown as Parameters<typeof planChangeDiscounts>[0]
    expect(planChangeDiscounts(sub, kept(Date.now() + DAY), 'business', 'year')).toBeUndefined()
  })

  it('quotes the switch with the discounts it would leave', async () => {
    liveSubscription = keptSubscription()
    await previewPaidPlanChange(kept(Date.now() + 10 * DAY), 'builder', 'year')
    expect(previewCalls.at(-1)).toMatchObject({ discounts: [{ coupon: PLANS.foundingOffer.couponId }] })
    await previewPaidPlanChange(kept(null), 'business', 'month')
    expect(previewCalls.at(-1)).toMatchObject({ discounts: '' })
  })
})

describe('createProCheckoutSession: comped', () => {
  it('sells nothing to a comp at a plan, or the unlimited comp', async () => {
    for (const comp of [{ compPlan: 'scale' }, { accountAllowance: null }]) {
      userDoc = comp
      await expect(
        createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'agency', interval: 'month' })
      ).rejects.toBeInstanceOf(CompedPlanError)
    }
    expect(checkoutCalls).toHaveLength(0)
    expect(subscriptionUpdates).toHaveLength(0)
  })
})

describe('freeAccountSplitFacts', () => {
  const named = () => {
    seed(4)
    const [a0, a1, a2, a3] = accounts
    Object.assign(a0, { platform: 'instagram', accountName: 'brand.example' })
    Object.assign(a1, { platform: 'youtube', accountName: 'Alex <Example>' })
    Object.assign(a2, { platform: 'google_business', accountName: 'Brand.example' })
    Object.assign(a3, { platform: 'linkedin', accountName: 'Brand.Example' })
  }

  it('names what Free keeps and pauses, and says it went by use', async () => {
    named()
    publishedPosts = { a0: 15, a2: 15 }
    expect(await freeAccountSplitFacts('u1')).toEqual({
      kept_accounts: 2,
      kept_accounts_en: 'Instagram (brand.example) and Google Business Profile (Brand.example)',
      kept_accounts_es: 'Instagram (brand.example) y Google Business Profile (Brand.example)',
      paused_accounts_en: 'YouTube (Alex Example) and LinkedIn (Brand.Example)',
      paused_accounts_es: 'YouTube (Alex Example) y LinkedIn (Brand.Example)',
      kept_by_use: true,
      account_use_days: 30,
    })
  })

  it('falls back to the oldest when no account was used', async () => {
    named()
    const facts = await freeAccountSplitFacts('u1')
    expect(facts.kept_by_use).toBe(false)
    expect(facts.kept_accounts_en).toBe('Instagram (brand.example) and YouTube (Alex Example)')
  })

  it('is empty when nothing pauses', async () => {
    seed(2)
    expect(await freeAccountSplitFacts('u1')).toEqual({})
  })
})

describe('scheduledPostsOnPausingAccounts', () => {
  beforeEach(() => {
    scheduledPosts = {}
    postQueries.length = 0
  })

  it('counts posts after the date on the accounts Free would pause, and only those', async () => {
    seed(4)
    // a0 and a1 are the most used and stay; a2 and a3 would pause.
    scheduledPosts = { a0: 9, a1: 9, a2: 2, a3: 1 }
    expect(await scheduledPostsOnPausingAccounts('u1', 5_000)).toBe(3)
    // After the use reads (two per account), the count on the pausing ones.
    const counted = postQueries.filter((q) => q.some(([f, , v]) => f === 'scheduledFor' && (v as { toMillis(): number }).toMillis() === 5_000))
    expect(counted.map((q) => q.find(([f]) => f === 'accountId')?.[2])).toEqual(['a2', 'a3'])
    expect(counted[0]).toEqual(
      expect.arrayContaining([
        ['status', '==', 'scheduled'],
        ['workspaceId', '==', 'ws1'],
        ['scheduledFor', '>', expect.objectContaining({ toMillis: expect.any(Function) })],
      ])
    )
  })

  it('reads no posts when nothing would pause', async () => {
    seed(PLANS.free.accounts)
    expect(await scheduledPostsOnPausingAccounts('u1', 5_000)).toBe(0)
    expect(postQueries).toEqual([])
  })
})

describe('createProCheckoutSession: the Stripe customer', () => {
  const start = () =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval: 'month' })

  it('creates no customer up front: Checkout gets the email and makes one only on payment', async () => {
    existingCustomer = null
    userDoc = {}
    await start()
    expect(checkoutCalls[0].customer).toBeUndefined()
    expect(checkoutCalls[0].customer_update).toBeUndefined()
    expect(checkoutCalls[0].customer_email).toBe('u1@example.com')
    expect(checkoutCalls[0].client_reference_id).toBe('u1')
  })

  it('reuses a customer the user already has', async () => {
    userDoc = {}
    await start()
    expect(checkoutCalls[0].customer).toBe('cus_1')
    expect(checkoutCalls[0].customer_email).toBeUndefined()
    expect(checkoutCalls[0].customer_update).toEqual({ address: 'auto', name: 'auto' })
  })
})

describe('syncProSubscription: a customer Checkout created', () => {
  const subscription = (status: string) =>
    ({
      id: 'sub_1',
      status,
      customer: 'cus_new',
      metadata: { flow: 'pro_plan', firebase_uid: 'u1' },
      items: { data: [{ price: { id: 'price_builder_m' }, current_period_end: 1_900_000_000 }] },
    }) as never

  it('records the customer on the user and stamps our ids on it', async () => {
    userDoc = {}
    await syncProSubscription(subscription('active'))
    expect(userUpdates[0]).toMatchObject({ stripeCustomerId: 'cus_new' })
    expect(customerUpdates).toEqual([
      { metadata: { firebase_uid: 'u1', user_id: 'u1', posthog_person_distinct_id: 'u1' } },
    ])
  })

  it('leaves a customer that already carries a uid alone', async () => {
    userDoc = {}
    checkoutCustomer = { id: 'cus_new', metadata: { firebase_uid: 'u1' } }
    await syncProSubscription(subscription('active'))
    expect(customerUpdates).toHaveLength(0)
  })

  it('records nothing for a payment that never went through', async () => {
    userDoc = {}
    await syncProSubscription(subscription('incomplete'))
    expect(userUpdates[0]?.stripeCustomerId).toBeUndefined()
    expect(customerUpdates).toHaveLength(0)
  })
})

describe('the event the checkout reminder starts from (#527)', () => {
  it.each([
    ['builder', 'month'],
    ['business', 'year'],
  ] as const)('opening a %s checkout by the %s says both, for the link back', async (plan, interval) => {
    userDoc = {}
    await createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan, interval })
    expect(eventProps.filter((e) => e.event === 'pro_checkout_started')).toEqual([expect.objectContaining({ plan, interval })])
  })
})

describe('EUR alongside USD (#3411)', () => {
  /** A plan item on a multi-currency price: `unit_amount` is always the USD default. */
  const item = (price: string, usdCents: number, extra: Record<string, unknown> = {}) => ({
    id: `si_${price}`,
    price: { id: price, currency: 'usd', unit_amount: usdCents, ...extra },
    quantity: 1,
    current_period_end: 1_900_000_000,
  })

  it('leaves the currency to Checkout, with no currency of its own on the session', async () => {
    userDoc = {}
    await createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval: 'month', currency: 'eur' })
    expect(checkoutCalls[0].currency).toBeUndefined()
    expect(checkoutCalls[0].line_items).toEqual([{ price: 'price_builder_m', quantity: 1 }])
    // The EUR currency option overrides Adaptive Pricing for EUR; elsewhere it still converts.
    expect(checkoutCalls[0].adaptive_pricing).toEqual({ enabled: true })
    expect(checkoutCalls[0].automatic_tax).toEqual({ enabled: true })
    expect(eventProps.find((e) => e.event === 'pro_checkout_started')).toMatchObject({ currency: 'eur' })
  })

  it('puts the founding offer on a EUR checkout as the same percent-off coupon', async () => {
    userDoc = { foundingOfferEndsAt: { toMillis: () => Date.now() + 30 * DAY } }
    await createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan: 'builder', interval: 'year', currency: 'eur' })
    // A percent-off coupon carries no currency, so Checkout can still present EUR.
    expect(checkoutCalls[0].discounts).toEqual([{ coupon: PLANS.foundingOffer.couponId }])
  })

  it('records a EUR subscription in EUR: its currency, and the EUR amount, not the USD default', async () => {
    userDoc = {}
    await syncProSubscription({
      id: 'sub_1',
      status: 'active',
      currency: 'eur',
      metadata: { flow: 'pro_plan', firebase_uid: 'u1' },
      items: { data: [item('price_builder_m', 1900)] },
    } as never)
    expect(userUpdates[0]).toMatchObject({ proCurrency: 'eur', proAmountCents: Math.round(PLANS.builder.monthlyEur * 100) })
    expect(eventProps.find((e) => e.event === 'pro_subscribed')).toMatchObject({ currency: 'eur' })
  })

  it('reads an item in the subscription currency: its currency option, else plans.json', () => {
    expect(itemUnitAmount(item('price_agency_y', 85200) as never, 'usd')).toBe(85200)
    expect(itemUnitAmount(item('price_agency_y', 85200, { currency_options: { eur: { unit_amount: 80000 } } }) as never, 'eur')).toBe(80000)
    expect(itemUnitAmount(item('price_agency_y', 85200) as never, 'eur')).toBe(Math.round(PLANS.agency.yearlyEur * 100))
    expect(itemUnitAmount(item('price_agency_extra_m', 100) as never, 'eur')).toBe(Math.round(PLANS.agency.extraAccountMonthlyEur * 100))
    // A price we know nothing about in that currency: no figure rather than a wrong one.
    expect(itemUnitAmount(item('price_legacy', 1900) as never, 'eur')).toBeNull()
  })

  it('takes a fixed-amount coupon off in the subscription currency (a coupon in EUR)', async () => {
    const eurCoupon = { id: 'eur-five', amount_off: 600, currency: 'usd', currency_options: { eur: { amount_off: 500 } } }
    const sub = (currency: string) =>
      ({ id: 'sub_1', currency, discounts: [{ coupon: eurCoupon }], items: { data: [item('price_builder_m', 1900)] } }) as never
    expect(await subscriptionAmountCents(sub('eur'))).toBe(Math.round(PLANS.builder.monthlyEur * 100) - 500)
    expect(await subscriptionAmountCents(sub('usd'))).toBe(1900 - 600)
    // A USD-only fixed coupon does not apply to a EUR subscription.
    const usdOnly = { id: 'usd-five', amount_off: 500, currency: 'usd' }
    expect(
      await subscriptionAmountCents({ id: 'sub_1', currency: 'eur', discounts: [{ coupon: usdOnly }], items: { data: [item('price_builder_m', 1900)] } } as never)
    ).toBe(Math.round(PLANS.builder.monthlyEur * 100))
  })

  it('changes plan on a USD subscription without moving its currency', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder', proInterval: 'month', proCurrency: 'usd' }
    liveSubscription = { id: 'sub_1', currency: 'usd', items: { data: [{ id: 'si_plan', price: { id: 'price_builder_m' } }] } }
    await changePaidPlan('u1', userDoc, 'business')
    // Stripe bills a multi-currency price in the subscription's currency; we never send one.
    expect(subscriptionUpdates[0].currency).toBeUndefined()
    expect(subscriptionUpdates[0]).toMatchObject({ items: [{ id: 'si_plan', price: 'price_business_m' }] })
    expect(eventProps.find((e) => e.event === 'plan_changed')).toMatchObject({ currency: 'usd' })
  })

  it("keeps a EUR subscription's downgrade in EUR: both schedule phases name its currency", async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proInterval: 'month', proCurrency: 'eur' }
    liveSubscription = { id: 'sub_1', currency: 'eur', items: { data: [{ id: 'si_plan', price: { id: 'price_business_m' } }] } }
    await changePaidPlan('u1', userDoc, 'builder')
    const phases = scheduleUpdates[0].phases as Array<Record<string, unknown>>
    expect(phases.map((phase) => phase.currency)).toEqual(['eur', 'eur'])
    expect(eventProps.find((e) => e.event === 'plan_changed')).toMatchObject({ currency: 'eur', at_period_end: true })
  })
})

describe('a subscriber on a retired price (#3550)', () => {
  // The plan prices were created again and the old ones archived, not
  // deleted: a subscription bought before keeps billing on its old ids.
  const onOld = (plan: string, interval: 'm' | 'y', extras?: number) => ({
    id: 'sub_1',
    status: 'active',
    metadata: { flow: 'pro_plan', firebase_uid: 'u1' },
    items: {
      data: [
        { id: 'si_plan', price: { id: `price_${plan}_old_${interval}` }, current_period_end: PERIOD_END },
        ...(extras === undefined
          ? []
          : [{ id: 'si_extra', price: { id: `price_agency_extra_old_${interval}` }, quantity: extras }]),
      ],
    },
  })

  it('is read as its plan and interval by the webhook', async () => {
    await syncProSubscription(onOld('scale', 'y') as never)
    expect(userUpdates[0]).toMatchObject({ proPlan: 'scale', proInterval: 'year' })
  })

  it('moves up onto the current price, and nothing on the old one reads as stray', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder', proInterval: 'month' }
    liveSubscription = onOld('builder', 'm')
    await changePaidPlan('u1', userDoc, 'business')
    // Exactly the plan item: an unrecognised one would be deleted as stray.
    expect(subscriptionUpdates[0].items).toEqual([{ id: 'si_plan', price: 'price_business_m' }])
    expect(userDoc.proPlan).toBe('business')
  })

  it('moves the plan and its extras off the old prices onto the current ones', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency', proInterval: 'month' }
    liveSubscription = onOld('agency', 'm', 2)
    seed(102)
    await changePaidPlan('u1', userDoc, 'agency', 'year')
    expect(subscriptionUpdates[0].items).toEqual([
      { id: 'si_plan', price: 'price_agency_y' },
      { id: 'si_extra', price: 'price_agency_extra_y' },
    ])
  })

  it('downgrades with the paid period left on the old price, then renews on the current one', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale', proInterval: 'month' }
    liveSubscription = onOld('scale', 'm')
    await changePaidPlan('u1', userDoc, 'builder')
    expect(subscriptionUpdates).toHaveLength(0)
    const phases = scheduleUpdates[0].phases as Array<Record<string, unknown>>
    // Stripe accepts an archived price in the phase it is already billing.
    expect(phases[0].items).toEqual([{ price: 'price_scale_old_m', quantity: 1 }])
    expect(phases[1].items).toEqual([{ price: 'price_builder_m', quantity: 1 }])
  })

  it('keeps the old extra-account price on a quantity change, which Stripe allows on an archived price', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency', proInterval: 'month' }
    liveSubscription = onOld('agency', 'm', 1)
    seed(103)
    await syncExtraAccounts('u1')
    expect(stripeCalls).not.toContain('del')
    expect(itemCalls.at(-1)).toEqual({ quantity: 3, proration_behavior: 'create_prorations' })
  })
})

describe('createProCheckoutSession: the holiday sale (HOLIDAY_OFFER)', () => {
  // Invented window and coupon: the real schedule is `holidayOffer` in plans.json.
  const startsAt = Date.parse('2031-12-20T00:00:00Z')
  const inside = startsAt + 3 * DAY
  const start = (interval: 'month' | 'year', plan: 'builder' | 'business' | 'scale' = 'builder') =>
    createProCheckoutSession({ userId: 'u1', userEmail: 'u1@example.com', plan, interval })
  const off = process.env.HOLIDAY_OFFER
  const blackFriday = PLANS.blackFridayOffer.enabled
  beforeEach(() => {
    jest.useFakeTimers({ now: inside, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })
    PLANS.blackFridayOffer.enabled = false
    process.env.HOLIDAY_OFFER = JSON.stringify({
      enabled: true,
      couponId: 'test-holiday-coupon',
      percentOff: 50,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(startsAt + 12 * DAY).toISOString(),
    })
    resetTrialOfferCouponCache()
    existingCustomer = null
    userDoc = {}
  })
  afterEach(() => {
    process.env.HOLIDAY_OFFER = off
    PLANS.blackFridayOffer.enabled = blackFriday
    jest.useRealTimers()
  })

  it('a yearly checkout takes the coupon, tagged holiday_yearly on the subscription and every event; monthly stays at list price', async () => {
    await start('year')
    await start('year', 'scale')
    await start('month')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([
      [{ coupon: 'test-holiday-coupon' }],
      [{ coupon: 'test-holiday-coupon' }],
      undefined,
    ])
    const tags = checkoutCalls.map((c) => (c.subscription_data as { metadata: Record<string, string> }).metadata.offer)
    expect(tags).toEqual(['holiday_yearly', 'holiday_yearly', undefined])
    const started = eventProps.filter((p) => p.event === 'pro_checkout_started')
    expect(started.map((p) => [p.offer, p.holiday_offer])).toEqual([
      ['holiday_yearly', true],
      ['holiday_yearly', true],
      [undefined, false],
    ])
    expect(eventProps.filter((p) => p.event === 'promo_offer_clicked')).toEqual([
      expect.objectContaining({ offer: 'holiday_yearly', plan_tier: 'builder', placement: 'app' }),
      expect.objectContaining({ offer: 'holiday_yearly', plan_tier: 'scale', placement: 'app' }),
    ])
  })

  it('switched off, or after its end, a yearly checkout is at list price', async () => {
    process.env.HOLIDAY_OFFER = JSON.stringify({ enabled: false })
    await start('year')
    process.env.HOLIDAY_OFFER = JSON.stringify({
      couponId: 'test-holiday-coupon',
      percentOff: 50,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(inside - 1000).toISOString(),
    })
    await start('year')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([undefined, undefined])
    expect(eventProps.some((p) => p.event === 'promo_offer_clicked')).toBe(false)
  })

  it('beside the trial-end offers it never stacks: monthly takes the first month off, yearly the sale', async () => {
    const trialEndsAt = inside + DAY
    userDoc = { proTrialEndsAt: at(trialEndsAt) }
    await start('month')
    await start('year')
    expect(checkoutCalls.map((c) => c.discounts)).toEqual([[{ coupon: 'test-trial-end-coupon' }], [{ coupon: 'test-holiday-coupon' }]])
    const tags = checkoutCalls.map((c) => (c.subscription_data as { metadata: Record<string, string> }).metadata.offer)
    expect(tags).toEqual(['trial_end_monthly', 'holiday_yearly'])
  })

  it('pro_subscribed says holiday_yearly, and the sale is not the trial-end redemption', async () => {
    jest.useRealTimers()
    await syncProSubscription({
      id: 'sub_1',
      status: 'active',
      currency: 'usd',
      metadata: { flow: 'pro_plan', firebase_uid: 'u1', offer: 'holiday_yearly' },
      items: { data: [{ price: { id: 'price_builder_y' }, current_period_end: 1_900_000_000 }] },
    } as never)
    expect(eventProps.find((p) => p.event === 'pro_subscribed')?.offer).toBe('holiday_yearly')
    expect(eventProps.some((p) => p.event === 'trial_offer_redeemed')).toBe(false)
    expect(userUpdates.some((u) => 'trialOfferRedeemedAt' in u)).toBe(false)
  })
})
