/**
 * The failed-renewal email's trigger (`payment_failed_notice`,
 * `billing/past-due-notices.ts`) and the daily pass that ends the grace
 * (`billing/past-due-sweep.ts`).
 */

const DAY = 86_400_000
const NOW = Date.parse('2026-12-10T09:00:00Z')
const ts = (ms: number) => ({ toMillis: () => ms })

let users: Record<string, Record<string, unknown>>
let updates: Array<{ id: string; fields: Record<string, unknown> }>
let events: Array<{ id: string; event: string; props: Record<string, unknown> }>

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }), now: () => ({ toMillis: () => Date.now() }) },
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ data: () => users[id] }),
        update: async (fields: Record<string, unknown>) => {
          updates.push({ id, fields })
          users[id] = { ...users[id], ...fields }
        },
      }),
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => ({
          docs: Object.entries(users)
            .filter(([, data]) => data[field] === value)
            .map(([id, data]) => ({
              id,
              data: () => data,
              ref: {
                update: async (fields: Record<string, unknown>) => {
                  updates.push({ id, fields })
                  users[id] = { ...users[id], ...fields }
                },
              },
            })),
        }),
      }),
    }),
  }),
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (id: string, event: string, props: Record<string, unknown>) => {
    events.push({ id, event, props })
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
jest.mock('@/lib/billing/trial-deadline', () => ({
  ...jest.requireActual('@/lib/billing/trial-deadline'),
  userTimeZone: async () => 'Europe/Madrid',
}))

const synced: string[] = []
const enforced: string[] = []
jest.mock('@/lib/billing/pro-subscription', () => ({
  syncProSubscription: async (subscription: { id: string }) => {
    synced.push(subscription.id)
  },
  enforcePlanAccountLimit: async (userId: string) => {
    enforced.push(userId)
    return { paused: 0, restored: 0 }
  },
  accountsByAge: async () => ({ live: [], paused: [] }),
}))
// The posts the lapse holds: `past-due-hold-posts.test.ts`.
jest.mock('@/lib/billing/hold-paused-account-posts', () => ({ holdPostsOnPausedAccounts: async () => 0 }))

import { notifyPaymentFailed } from '@/lib/billing/past-due-notices'
import { sweepPastDuePlans } from '@/lib/billing/past-due-sweep'
import { verifyCardUpdateToken } from '@/lib/billing/card-update-token'

const invoice = (id = 'in_1', url: string | null = 'https://invoice.stripe.com/i/in_1') =>
  ({ id, hosted_invoice_url: url }) as never

beforeEach(() => {
  users = {}
  updates = []
  events = []
  synced.length = 0
  enforced.length = 0
})

describe('payment_failed_notice', () => {
  beforeEach(() => {
    users.u1 = { proSubscriptionId: 'sub_1', proStatus: 'past_due', proPlan: 'builder', proPastDueSince: ts(NOW) }
  })

  it('carries the plan, the grace end on the reader clock and the link that pays', async () => {
    expect(await notifyPaymentFailed('u1', invoice(), { status: 'past_due' } as never, 'plans', NOW)).toBe(true)
    expect(events).toHaveLength(1)
    expect(events[0].event).toBe('payment_failed_notice')
    expect(events[0].props).toMatchObject({
      billing_model: 'plans',
      plan: 'builder',
      plan_name: 'Pro',
      invoice_id: 'in_1',
      grace_days: 7,
      grace_ends_at: new Date(NOW + 7 * DAY).toISOString(),
      grace_end_on_en: 'December 17',
      grace_end_on_es: '17 de diciembre',
      grace_end_at_en: 'December 17 at 10:00 (Madrid time)',
      update_card_url: 'https://invoice.stripe.com/i/in_1',
    })
    expect(users.u1.proPastDueInvoiceUrl).toBe('https://invoice.stripe.com/i/in_1')
  })

  it('is sent once per invoice, not once per retry', async () => {
    await notifyPaymentFailed('u1', invoice(), { status: 'past_due' } as never, 'plans', NOW)
    expect(await notifyPaymentFailed('u1', invoice(), { status: 'past_due' } as never, 'plans', NOW + DAY)).toBe(false)
    expect(events).toHaveLength(1)
    // The next renewal's invoice failing is news again.
    await notifyPaymentFailed('u1', invoice('in_2'), { status: 'past_due' } as never, 'plans', NOW + 31 * DAY)
    expect(events).toHaveLength(2)
  })

  it('starts the grace itself when it lands before the subscription update', async () => {
    users.u1 = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
    await notifyPaymentFailed('u1', invoice(), { status: 'past_due' } as never, 'plans', NOW)
    expect((users.u1.proPastDueSince as { toMillis: () => number }).toMillis()).toBe(NOW)
  })

  it('says nothing for a first checkout whose card failed', async () => {
    expect(await notifyPaymentFailed('u1', invoice(), { status: 'incomplete' } as never, 'plans', NOW)).toBe(false)
    expect(events).toHaveLength(0)
  })

  it('falls back to the plan page without an invoice link', async () => {
    await notifyPaymentFailed('u1', invoice('in_1', null), { status: 'past_due' } as never, 'plans', NOW)
    expect(events[0].props.update_card_url).toBe('https://antwork.io/billing')
  })

  describe('billing_update_url, the button', () => {
    const original = process.env.MCP_CONNECT_SECRET
    afterEach(() => {
      if (original === undefined) delete process.env.MCP_CONNECT_SECRET
      else process.env.MCP_CONNECT_SECRET = original
    })

    it("is a signed no-sign-in link for this user, valid past the grace end, beside billing_url", async () => {
      process.env.MCP_CONNECT_SECRET = 'test-secret'
      await notifyPaymentFailed('u1', invoice(), { status: 'past_due' } as never, 'plans', NOW)
      const url = new URL(events[0].props.billing_update_url as string)
      expect(url.pathname).toBe('/api/billing/update-card')
      // Still valid at day 20: Stripe keeps retrying after the 7-day grace.
      const claims = verifyCardUpdateToken(url.searchParams.get('t'), NOW + 20 * DAY)
      expect(claims?.uid).toBe('u1')
      expect(events[0].props.billing_url).toBe('https://antwork.io/billing')
    })

    it('is the invoice page when nothing can sign it', async () => {
      delete process.env.MCP_CONNECT_SECRET
      await notifyPaymentFailed('u1', invoice(), { status: 'past_due' } as never, 'plans', NOW)
      expect(events[0].props.billing_update_url).toBe('https://invoice.stripe.com/i/in_1')
    })
  })

  it('names the old model Pro and reads its own stamp', async () => {
    users.u2 = { plan: 'pro', subscriptionStatus: 'past_due', subscriptionPastDueSince: ts(NOW - DAY) }
    await notifyPaymentFailed('u2', invoice(), { status: 'past_due' } as never, 'legacy', NOW)
    expect(events[0].props).toMatchObject({
      billing_model: 'legacy',
      plan_name: 'Pro',
      grace_ends_at: new Date(NOW + 6 * DAY).toISOString(),
    })
    expect(users.u2).not.toHaveProperty('proPastDueInvoiceUrl')
  })
})

describe('the daily past-due pass', () => {
  const stripe = (statuses: Record<string, string>) =>
    ({ subscriptions: { retrieve: async (id: string) => ({ id, status: statuses[id] }) } }) as never

  it('pauses down to Free only past the grace, and stamps an unstamped one', async () => {
    users.inside = { proStatus: 'past_due', proSubscriptionId: 'sub_in', proPastDueSince: ts(NOW - 2 * DAY) }
    users.over = { proStatus: 'past_due', proSubscriptionId: 'sub_over', proPastDueSince: ts(NOW - 8 * DAY) }
    users.fresh = { proStatus: 'past_due', proSubscriptionId: 'sub_fresh' }
    users.fine = { proStatus: 'active', proSubscriptionId: 'sub_fine' }
    const result = await sweepPastDuePlans(stripe({ sub_in: 'past_due', sub_over: 'past_due', sub_fresh: 'past_due' }), {
      nowMs: NOW,
    })
    expect(result).toMatchObject({ checked: 3, lapsed: 1, stamped: 1, resynced: 0, failed: 0 })
    expect(enforced).toEqual(['over'])
    expect((users.fresh.proPastDueSince as { toMillis: () => number }).toMillis()).toBe(NOW)
  })

  it('tells the customer once when the grace ends and the accounts pause, never inside it', async () => {
    users.inside = { proStatus: 'past_due', proSubscriptionId: 'sub_in', proPlan: 'builder', proPastDueSince: ts(NOW - 2 * DAY) }
    users.over = { proStatus: 'past_due', proSubscriptionId: 'sub_over', proPlan: 'builder', proPastDueSince: ts(NOW - 8 * DAY) }
    const statuses = stripe({ sub_in: 'past_due', sub_over: 'past_due' })
    const first = await sweepPastDuePlans(statuses, { nowMs: NOW })
    expect(first.pausedNotified).toBe(1)
    const paused = events.filter((e) => e.event === 'past_due_accounts_paused')
    expect(paused).toEqual([expect.objectContaining({ id: 'over' })])
    expect(paused[0].props).toMatchObject({ plan_name: 'Pro', billing_model: 'plans' })
    expect(String(paused[0].props.billing_update_url)).toBeTruthy()
    expect(users.over.pastDuePausedNotifiedAt).toBeDefined()
    // The next daily runs pause again (idempotent) but say nothing again.
    for (const day of [1, 2]) await sweepPastDuePlans(statuses, { nowMs: NOW + day * DAY })
    expect(events.filter((e) => e.event === 'past_due_accounts_paused')).toHaveLength(1)
  })

  it("gives the pause email a card link that works until Stripe's retries end", async () => {
    const original = process.env.MCP_CONNECT_SECRET
    process.env.MCP_CONNECT_SECRET = 'test-secret'
    try {
      users.over = { proStatus: 'past_due', proSubscriptionId: 'sub_over', proPlan: 'builder', proPastDueSince: ts(NOW - 8 * DAY) }
      await sweepPastDuePlans(stripe({ sub_over: 'past_due' }), { nowMs: NOW })
      const url = new URL(events.find((e) => e.event === 'past_due_accounts_paused')!.props.billing_update_url as string)
      // Stripe's retries run about two weeks from the first failure: 6 more days here.
      expect(verifyCardUpdateToken(url.searchParams.get('t'), NOW + 6 * DAY)?.uid).toBe('over')
    } finally {
      if (original === undefined) delete process.env.MCP_CONNECT_SECRET
      else process.env.MCP_CONNECT_SECRET = original
    }
  })

  describe('a customer already past due before this shipped', () => {
    const withInvoice = (finalizedMs: number) =>
      ({
        subscriptions: {
          retrieve: async (id: string) => ({
            id,
            status: 'past_due',
            latest_invoice: { id: 'in_open', status_transitions: { finalized_at: finalizedMs / 1000 } },
          }),
        },
      }) as never

    it('counts the grace from the open invoice, so one inside it keeps the plan', async () => {
      // Failed on day -2, and the legacy `plan` field already reads free.
      users.u1 = { proStatus: 'past_due', proSubscriptionId: 'sub_1', proPlan: 'business', plan: 'free' }
      const result = await sweepPastDuePlans(withInvoice(NOW - 2 * DAY), { nowMs: NOW })
      expect(result).toMatchObject({ stamped: 1, lapsed: 0 })
      expect((users.u1.proPastDueSince as { toMillis: () => number }).toMillis()).toBe(NOW - 2 * DAY)
      expect(enforced).toEqual([])
      const { resolvePlanEntitlements } = jest.requireActual('@/lib/billing/entitlements')
      expect(resolvePlanEntitlements(users.u1, NOW).tier).toBe('business')
    })

    it('ends the grace at once for one already past it', async () => {
      users.u1 = { proStatus: 'past_due', proSubscriptionId: 'sub_1', proPlan: 'business' }
      const result = await sweepPastDuePlans(withInvoice(NOW - 9 * DAY), { nowMs: NOW })
      expect(result).toMatchObject({ stamped: 1, lapsed: 1 })
      expect(enforced).toEqual(['u1'])
    })

    it('the next payment failure stamps from the invoice and writes no plan', async () => {
      users.u1 = { proStatus: 'past_due', proSubscriptionId: 'sub_1', proPlan: 'builder' }
      const firstAttempt = { status_transitions: { finalized_at: (NOW - 3 * DAY) / 1000 } }
      await notifyPaymentFailed('u1', { ...(invoice() as object), ...firstAttempt } as never, { status: 'past_due' } as never, 'plans', NOW)
      expect((users.u1.proPastDueSince as { toMillis: () => number }).toMillis()).toBe(NOW - 3 * DAY)
      expect(events[0].props.grace_ends_at).toBe(new Date(NOW + 4 * DAY).toISOString())
      for (const { fields } of updates) {
        expect(fields).not.toHaveProperty('plan')
        expect(fields).not.toHaveProperty('proPlan')
        expect(fields).not.toHaveProperty('proStatus')
      }
      const { resolvePlanEntitlements } = jest.requireActual('@/lib/billing/entitlements')
      expect(resolvePlanEntitlements(users.u1, NOW).tier).toBe('builder')
    })
  })

  it('re-syncs a recovery or a cancellation whose webhook never arrived', async () => {
    users.paid = { proStatus: 'past_due', proSubscriptionId: 'sub_paid', proPastDueSince: ts(NOW - 9 * DAY) }
    const result = await sweepPastDuePlans(stripe({ sub_paid: 'active' }), { nowMs: NOW })
    expect(result.resynced).toBe(1)
    expect(synced).toEqual(['sub_paid'])
    expect(enforced).toEqual([])
  })

  it('writes nothing on a dry run', async () => {
    users.over = { proStatus: 'past_due', proSubscriptionId: 'sub_over', proPastDueSince: ts(NOW - 8 * DAY) }
    users.fresh = { proStatus: 'past_due', proSubscriptionId: 'sub_fresh' }
    const result = await sweepPastDuePlans(stripe({ sub_over: 'past_due', sub_fresh: 'past_due' }), {
      nowMs: NOW,
      dryRun: true,
    })
    expect(result).toMatchObject({ lapsed: 1, stamped: 1, pausedNotified: 0 })
    expect(enforced).toEqual([])
    expect(updates).toEqual([])
    expect(events).toEqual([])
  })
})
