/**
 * Every paid Stripe charge gets a BeeL. invoice in euros, and every refund a
 * corrective (src/lib/billing/beel). Stripe and BeeL. are test doubles here:
 * nothing reaches either API.
 */
import type Stripe from 'stripe'

type Json = Record<string, unknown>

/** An in-memory Firestore with what this code uses: get, set (merge), update with dotted paths, where ==. */
class MemoryFirestore {
  readonly docs = new Map<string, Json>()
  private apply(prev: Json, patch: Json, dotted: boolean): Json {
    const next: Json = JSON.parse(JSON.stringify(prev))
    for (const [key, value] of Object.entries(patch)) {
      const path = dotted ? key.split('.') : [key]
      let target = next
      for (const part of path.slice(0, -1)) {
        target[part] = (target[part] as Json) ?? {}
        target = target[part] as Json
      }
      const leaf = path[path.length - 1]
      if (value === '__delete') delete target[leaf]
      else target[leaf] = value === undefined ? undefined : JSON.parse(JSON.stringify(value))
    }
    return next
  }
  collection(name: string) {
    const key = (id: string) => `${name}/${id}`
    const doc = (id: string) => ({
      id,
      get: async () => ({ exists: this.docs.has(key(id)), data: () => this.docs.get(key(id)) }),
      set: async (data: Json, opts?: { merge?: boolean }) => {
        this.docs.set(key(id), this.apply(opts?.merge ? (this.docs.get(key(id)) ?? {}) : {}, data, false))
      },
      update: async (patch: Json) => {
        const prev = this.docs.get(key(id))
        if (!prev) throw new Error('no document')
        this.docs.set(key(id), this.apply(prev, patch, true))
      },
    })
    return {
      doc,
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => ({
          docs: [...this.docs.entries()]
            .filter(([k, d]) => k.startsWith(`${name}/`) && d[field] === value)
            .map(([k, d]) => ({ id: k.slice(name.length + 1), data: () => d })),
        }),
      }),
    }
  }
}

let db: MemoryFirestore
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'now', delete: () => '__delete' },
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))

import { eurRateForCharge, ecbEurPer, parseEcbXml, toEur, formatOriginal } from '@/lib/billing/beel/exchange-rate'
import { planCorrective, planInvoice, type ChargeFacts } from '@/lib/billing/beel/invoice-payload'
import {
  adminOutcome,
  beelConfig,
  beelInvoicesNeedingAction,
  complianceCheck,
  syncBeelInvoicesAwaitingAnswer,
  syncChargeInvoices,
  type BeelCompanyInvoices,
} from '@/lib/billing/beel/beel-invoicing'

const DAY = '2026-12-01'
const CREATED = Date.parse(`${DAY}T12:00:00Z`) / 1000
const ecb = { eurPer: jest.fn(async () => 0.9) }

describe('the exchange rate', () => {
  const stripe = (bt: Partial<Stripe.BalanceTransaction>) =>
    ({ balanceTransactions: { retrieve: jest.fn(async () => bt) } }) as unknown as Stripe

  it('is 1 for a charge in euros, with no lookup', async () => {
    const s = stripe({})
    expect(await eurRateForCharge({ currency: 'eur', created: CREATED, balance_transaction: 'txn_1' }, s, ecb)).toEqual({ rate: 1, source: 'none', date: DAY })
    expect(s.balanceTransactions.retrieve).not.toHaveBeenCalled()
  })

  it("is Stripe's own rate when the charge settled in euros", async () => {
    const rate = await eurRateForCharge({ currency: 'usd', created: CREATED, balance_transaction: 'txn_1' }, stripe({ currency: 'eur', exchange_rate: 0.925 }), ecb)
    expect(rate).toEqual({ rate: 0.925, source: 'stripe', date: DAY })
  })

  it("chains Stripe's rate with the ECB's when the charge settled in another currency", async () => {
    const rate = await eurRateForCharge({ currency: 'gbp', created: CREATED, balance_transaction: 'txn_1' }, stripe({ currency: 'usd', exchange_rate: 1.25 }), ecb)
    expect(rate).toEqual({ rate: 1.125, source: 'stripe+ecb', date: DAY })
    expect(ecb.eurPer).toHaveBeenCalledWith('usd', DAY)
    const same = await eurRateForCharge({ currency: 'usd', created: CREATED, balance_transaction: 'txn_1' }, stripe({ currency: 'usd', exchange_rate: null }), ecb)
    expect(same).toEqual({ rate: 0.9, source: 'ecb', date: DAY })
  })

  it('reads the ECB rate of the latest day on or before the charge', () => {
    const days = parseEcbXml(`<Cube><Cube time='2026-12-02'><Cube currency='USD' rate='1.10'/></Cube><Cube time='2026-11-28'><Cube currency='USD' rate='1.25'/><Cube currency='JPY' rate='160'/></Cube></Cube>`)
    expect(ecbEurPer(days, 'usd', '2026-12-01')).toBeCloseTo(0.8)
    expect(ecbEurPer(days, 'USD', '2026-12-02')).toBeCloseTo(1 / 1.1)
    expect(ecbEurPer(days, 'rsd', '2026-12-02')).toBeNull()
  })

  it('converts minor units, zero-decimal currencies included', () => {
    expect(toEur(2299, 'usd', 0.925)).toBe(21.27)
    expect(toEur(3000, 'jpy', 0.006)).toBe(18)
    expect(formatOriginal(2299, 'usd')).toBe('22.99 USD')
    expect(formatOriginal(3000, 'jpy')).toBe('3000 JPY')
  })
})

const spainAddress = { line1: 'Calle Mayor 1', line2: null, postalCode: '28001', city: 'Madrid', state: 'Madrid', country: 'ES' }
const facts = (over: Partial<ChargeFacts> = {}): ChargeFacts => ({
  chargeId: 'ch_1',
  stripeInvoiceId: 'in_1',
  currency: 'usd',
  amount: 2299,
  rate: { rate: 0.925, source: 'stripe', date: DAY },
  buyer: { name: 'Ana López', email: 'ana@example.com', address: spainAddress, taxIds: [] },
  lines: [
    {
      description: '1 × Pro (at $19.00 / month)',
      quantity: 1,
      amount: 1900,
      discount: 0,
      taxInclusive: false,
      taxes: [{ amount: 399, taxableAmount: 1900, percentage: 21, country: 'ES', taxabilityReason: 'standard_rated' }],
    },
  ],
  ...over,
})

describe('the invoice payload', () => {
  it('states VAT and totals in euros, with a note of the original charge', () => {
    const plan = planInvoice(facts())
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(plan.type).toBe('SIMPLIFIED')
    expect(plan.body).toMatchObject({
      type: 'SIMPLIFIED',
      external_ref: 'ch_1',
      recipient: { legal_name: 'Ana López' },
      lines: [{ description: '1 × Pro', quantity: 1, total_excluding_tax: 17.58, nature: 'SERVICES', main_tax: { type: 'IVA', percentage: 21, regime_key: '01' } }],
      options: { issue_directly: true },
    })
    expect(plan.body.notes).toBe('Original charge: 22.99 USD. Exchange rate: 1 USD = 0.925000 EUR (Stripe, 2026-12-01).')
    expect(plan.body.recipient).not.toHaveProperty('nif')
  })

  it('takes the same path for a charge in euros, with no conversion and no note', () => {
    const plan = planInvoice(facts({ currency: 'eur', rate: { rate: 1, source: 'none', date: DAY } }))
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(plan.body.lines[0].total_excluding_tax).toBe(19)
    expect(plan.body.notes).toBeUndefined()
  })

  it('names a Spanish business by its NIF on a full invoice', () => {
    const plan = planInvoice(facts({ buyer: { name: 'Acme SL', email: null, address: spainAddress, taxIds: [{ type: 'eu_vat', value: 'ESB12345674' }] } }))
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(plan.type).toBe('STANDARD')
    expect(plan.body.recipient).toMatchObject({ legal_name: 'Acme SL', nif: 'B12345674', address: { street: 'Calle Mayor 1', country_code: 'ES' } })
    expect(plan.body.lines[0]).toMatchObject({ irpf_rate: 0 })
  })

  it('invoices an EU business under reverse charge as not subject, identified by its VAT number', () => {
    const plan = planInvoice(
      facts({
        buyer: { name: 'Tech GmbH', email: null, address: { ...spainAddress, city: 'Berlin', postalCode: '10115', country: 'DE' }, taxIds: [{ type: 'eu_vat', value: 'DE123456789' }] },
        lines: [{ ...facts().lines[0], taxes: [{ amount: 0, taxableAmount: 1900, percentage: 0, country: 'DE', taxabilityReason: 'reverse_charge' }] }],
      })
    )
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(plan.type).toBe('STANDARD')
    expect(plan.body.recipient.alternative_id).toEqual({ type: 'NIF_IVA', number: 'DE123456789', country_code: 'DE' })
    expect(plan.body.lines[0]).toMatchObject({ main_tax: { percentage: 0, regime_key: '01' }, exemption_reason: 'NO_SUJETA_LOCALIZACION' })
  })

  it("keeps another EU country's VAT under OSS (regime 17) on a simplified invoice", () => {
    const plan = planInvoice(
      facts({
        buyer: { name: 'Hans', email: null, address: { ...spainAddress, country: 'DE' }, taxIds: [] },
        lines: [{ ...facts().lines[0], taxes: [{ amount: 361, taxableAmount: 1900, percentage: 19, country: 'DE', taxabilityReason: 'standard_rated' }] }],
      })
    )
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(plan.type).toBe('SIMPLIFIED')
    expect(plan.body.lines[0]).toMatchObject({ main_tax: { percentage: 19, regime_key: '17' } })
    expect(plan.body.lines[0]).not.toHaveProperty('exemption_reason')
  })

  it('leaves an unidentified buyer outside the EU for an admin, rather than guess an identifier', () => {
    const plan = planInvoice(
      facts({
        buyer: { name: 'Sam', email: null, address: { ...spainAddress, city: 'Austin', postalCode: '73301', country: 'US' }, taxIds: [] },
        lines: [{ ...facts().lines[0], taxes: [{ amount: 0, taxableAmount: 1900, percentage: 0, country: 'US', taxabilityReason: 'not_collecting' }] }],
      })
    )
    expect(plan).toMatchObject({ kind: 'needs_attention', reason: 'unidentified_buyer_not_subject' })
  })

  it('leaves a full invoice without a complete address for an admin', () => {
    const plan = planInvoice(facts({ buyer: { name: 'Acme SL', email: null, address: null, taxIds: [{ type: 'es_cif', value: 'B12345674' }] } }))
    expect(plan).toMatchObject({ kind: 'needs_attention', reason: 'incomplete_recipient' })
  })

  it('corrects a full refund in total and a partial one line by line, at the original rate', () => {
    const lines = [{ description: '1 × Pro', base: 17.58, percentage: 21, regimeKey: '01' as const, exemption: null }]
    const original = { type: 'STANDARD' as const, lines, amount: 2299, currency: 'usd', rate: { rate: 0.925, source: 'stripe' as const, date: DAY } }
    const total = planCorrective(original, { refundId: 're_1', amount: 2299, reason: 'requested_by_customer', created: CREATED })
    expect(total).toMatchObject({ rectification_type: 'TOTAL', rectification_code: 'R1', external_ref: 're_1', circumstance_date: DAY })
    expect(total.lines).toBeUndefined()
    const partial = planCorrective(original, { refundId: 're_2', amount: 1150, reason: 'duplicate', created: CREATED })
    expect(partial).toMatchObject({ rectification_type: 'PARTIAL', rectification_code: 'R4' })
    expect(partial.lines).toEqual([
      { description: 'Refund - 1 × Pro', quantity: -1, unit_price: 8.79, nature: 'SERVICES', main_tax: { type: 'IVA', percentage: 21, regime_key: '01' }, irpf_rate: 0 },
    ])
    expect(partial.notes).toContain('0.925000 EUR')
    expect(planCorrective({ ...original, type: 'SIMPLIFIED' }, { refundId: 're_3', amount: 100, reason: 'duplicate', created: CREATED }).rectification_code).toBe('R5')
  })
})

describe('issuing through BeeL.', () => {
  let refunds: Array<Partial<Stripe.Refund>>
  let exchangeRate: number
  let buyerOverride: Json
  let taxOverride: Json | null
  const stripe = {
    charges: {
      retrieve: jest.fn(async (id: string) => ({ id, status: 'succeeded', amount: 2299, currency: 'usd', created: CREATED, customer: 'cus_1', payment_intent: 'pi_1', balance_transaction: 'txn_1', billing_details: {} })),
    },
    balanceTransactions: { retrieve: jest.fn(async () => ({ currency: 'eur', exchange_rate: exchangeRate })) },
    invoicePayments: { list: jest.fn(async () => ({ data: [{ invoice: 'in_1' }] })) },
    invoices: {
      retrieve: jest.fn(async () => ({ id: 'in_1', customer_name: 'Ana López', customer_email: 'ana@example.com', customer_address: { line1: 'Calle Mayor 1', line2: null, postal_code: '28001', city: 'Madrid', state: 'Madrid', country: 'ES' }, customer_tax_ids: [], ...buyerOverride })),
      listLineItems: jest.fn(() =>
        (async function* () {
          yield {
            description: '1 × Pro (at $19.00 / month)',
            quantity: 1,
            amount: 1900,
            discount_amounts: [],
            taxes: [taxOverride ?? { amount: 399, taxable_amount: 1900, tax_behavior: 'exclusive', taxability_reason: 'standard_rated', tax_rate_details: { tax_rate: 'txr_1' } }],
          }
        })()
      ),
    },
    taxRates: { retrieve: jest.fn(async () => ({ id: 'txr_1', percentage: 21, effective_percentage: 21, country: 'ES' })) },
    refunds: { list: jest.fn(async () => ({ data: refunds })) },
  } as unknown as Stripe

  let created: Array<{ body: Json; key?: string }>
  let correctives: Array<{ id: string; body: Json; key?: string }>
  let failNext: Error | null
  const beel: BeelCompanyInvoices = {
    createOnce: jest.fn(async (body, _p, options) => {
      if (failNext) {
        const error = failNext
        failNext = null
        throw error
      }
      // Like BeeL.: a second create with the same external_ref returns the first invoice.
      const existing = created.find((c) => c.body.external_ref === body.external_ref)
      if (!existing) created.push({ body: body as unknown as Json, key: options?.idempotencyKey })
      return { id: 'beel_inv_1', invoice_number: 'F-2026-0001' }
    }),
    createCorrective: jest.fn(async (id, body, options) => {
      correctives.push({ id, body: body as unknown as Json, key: options?.idempotencyKey })
      return { id: `beel_corr_${correctives.length}`, invoice_number: `R-2026-000${correctives.length}` }
    }),
    list: jest.fn(async ({ external_ref }) => ({
      invoices: correctives.filter((c) => c.body.external_ref === external_ref).map((_c, i) => ({ id: `beel_corr_${i + 1}`, type: 'CORRECTIVE' })),
    })),
    // Like BeeL. under TicketBAI: each invoice's `compliance`, accepted unless a test says otherwise.
    get: jest.fn(async (id: string) => ({ id, compliance: [tbai(compliance[id] ?? 'FULFILLED')] })),
  }
  let compliance: Record<string, string>
  const tbai = (status: string) => ({
    type: 'TICKETBAI',
    status,
    system_status: { FULFILLED: 'ticketbai:CORRECTO', IN_PROGRESS: 'ticketbai:PENDIENTE', REJECTED: 'ticketbai:NO_GENERADO' }[status] ?? null,
  })

  beforeEach(() => {
    db = new MemoryFirestore()
    created = []
    correctives = []
    refunds = []
    failNext = null
    exchangeRate = 0.925
    buyerOverride = {}
    taxOverride = null
    compliance = {}
    jest.clearAllMocks()
  })

  it('keeps a charge it will not decide for an admin, and issues it once the buyer is identified', async () => {
    buyerOverride = { customer_name: 'Sam Lee', customer_address: { line1: '1 Main St', line2: null, postal_code: '73301', city: 'Austin', state: 'TX', country: 'US' } }
    taxOverride = { amount: 0, taxable_amount: 1900, tax_behavior: 'exclusive', taxability_reason: 'not_collecting', tax_rate_details: null }
    expect(await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })).toEqual({ status: 'needs_attention', correctives: 0 })
    expect(beel.createOnce).not.toHaveBeenCalled()
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ status: 'needs_attention', reason: 'unidentified_buyer_not_subject' })

    buyerOverride = { ...buyerOverride, customer_tax_ids: [{ type: 'us_ein', value: '12-3456789' }] }
    expect(await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })).toEqual({ status: 'issued', correctives: 0 })
    expect(created[0].body).toMatchObject({
      type: 'STANDARD',
      recipient: { alternative_id: { type: 'OTHER_DOCUMENT', number: '123456789', country_code: 'US' } },
      lines: [{ exemption_reason: 'NO_SUJETA_LOCALIZACION', main_tax: { percentage: 0 } }],
    })
  })

  it('issues one invoice per charge, however often the webhook arrives', async () => {
    expect(await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })).toEqual({ status: 'issued', correctives: 0 })
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(beel.createOnce).toHaveBeenCalledTimes(1)
    expect(created).toHaveLength(1)
    expect(created[0].key).toBe('antwork-invoice-ch_1')
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ status: 'issued', beelInvoiceId: 'beel_inv_1', beelNumber: 'F-2026-0001', rate: { rate: 0.925 } })
  })

  it('keeps a failure on the record, throws for the retry, and retries at the first rate with the same key', async () => {
    failNext = new Error('BeeL. unreachable')
    await expect(syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })).rejects.toThrow('BeeL. unreachable')
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ status: 'failed', lastError: 'BeeL. unreachable', attempts: 1 })

    exchangeRate = 0.5 // a later rate must not change the invoice of an earlier charge
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ status: 'issued', attempts: 2, rate: { rate: 0.925 } })
    expect(db.docs.get('beel_invoices/ch_1')).not.toHaveProperty('lastError')
    expect((created[0].body.lines as Json[])[0]).toMatchObject({ total_excluding_tax: 17.58 })
    expect((beel.createOnce as jest.Mock).mock.calls.map((c) => c[2].idempotencyKey)).toEqual(['antwork-invoice-ch_1', 'antwork-invoice-ch_1'])
  })

  it('issues one corrective per refund, at the original rate, and never twice', async () => {
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    refunds = [{ id: 're_1', status: 'succeeded', amount: 1150, reason: 'requested_by_customer', created: CREATED }]
    exchangeRate = 0.5
    expect(await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })).toEqual({ status: 'issued', correctives: 1 })
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(correctives).toHaveLength(1)
    expect(correctives[0]).toMatchObject({ id: 'beel_inv_1', key: 'antwork-corrective-re_1', body: { rectification_type: 'PARTIAL', rectification_code: 'R5', external_ref: 're_1' } })
    expect((correctives[0].body.lines as Json[])[0]).toMatchObject({ quantity: -1, unit_price: 8.79 })

    refunds.push({ id: 're_2', status: 'succeeded', amount: 1149, reason: null, created: CREATED + 60 })
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(correctives.map((c) => c.body.external_ref)).toEqual(['re_1', 're_2'])
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ correctives: { re_1: { status: 'issued' }, re_2: { status: 'issued' } }, correctiveFailed: false })
  })

  it('finds a corrective BeeL. already holds instead of issuing it again', async () => {
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    correctives.push({ id: 'beel_inv_1', body: { external_ref: 're_1' } })
    refunds = [{ id: 're_1', status: 'succeeded', amount: 2299, reason: null, created: CREATED }]
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(beel.createCorrective).not.toHaveBeenCalled()
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ correctives: { re_1: { status: 'issued', beelInvoiceId: 'beel_corr_1' } } })
  })

  it("reads the tax system's answer back, and keeps reading it until it is final", async () => {
    compliance = { beel_inv_1: 'IN_PROGRESS' }
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({
      status: 'issued',
      compliance: { state: 'pending', systems: [{ type: 'TICKETBAI', status: 'IN_PROGRESS', systemStatus: 'ticketbai:PENDIENTE' }] },
      complianceIssue: 'pending',
    })

    compliance = {}
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ compliance: { state: 'accepted' }, complianceIssue: null })
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(beel.get).toHaveBeenCalledTimes(2) // a final answer is not read again
  })

  it("reads a corrective's answer once TicketBAI gives it, from the nightly sweep", async () => {
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    compliance = { beel_corr_1: 'IN_PROGRESS' }
    refunds = [{ id: 're_1', status: 'succeeded', amount: 2299, reason: null, created: CREATED }]
    expect(await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })).toEqual({ status: 'issued', correctives: 1 })
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ correctives: { re_1: { status: 'issued', compliance: { state: 'pending' } } }, complianceIssue: 'pending' })

    compliance = { beel_corr_1: 'REJECTED' }
    expect(await syncBeelInvoicesAwaitingAnswer(stripe, { invoices: beel, ecb })).toEqual({ checked: 1, failed: 0 })
    expect(correctives).toHaveLength(1)
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ correctives: { re_1: { compliance: { state: 'rejected' } } }, complianceIssue: 'rejected' })
    expect(await syncBeelInvoicesAwaitingAnswer(stripe, { invoices: beel, ecb })).toEqual({ checked: 0, failed: 0 })
  })

  it('lists a corrective TicketBAI rejected as failed, not done', async () => {
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    compliance = { beel_corr_1: 'REJECTED' }
    refunds = [{ id: 're_1', status: 'succeeded', amount: 2299, reason: null, created: CREATED }]
    await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({
      status: 'issued',
      complianceIssue: 'rejected',
      correctives: { re_1: { status: 'issued', compliance: { state: 'rejected', systems: [{ systemStatus: 'ticketbai:NO_GENERADO' }] } } },
    })
    const rows = await beelInvoicesNeedingAction()
    expect(rows).toEqual([expect.objectContaining({ id: 'ch_1', outcome: 'failed' })])
  })

  it('counts an answer it could not read as still due, and reads it on the next run', async () => {
    ;(beel.get as jest.Mock).mockRejectedValueOnce(new Error('BeeL. unreachable'))
    expect(await syncChargeInvoices(stripe, 'ch_1', { invoices: beel, ecb })).toEqual({ status: 'issued', correctives: 0 })
    expect(db.docs.get('beel_invoices/ch_1')).not.toHaveProperty('compliance')
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ complianceIssue: 'pending' })
    await syncBeelInvoicesAwaitingAnswer(stripe, { invoices: beel, ecb })
    expect(db.docs.get('beel_invoices/ch_1')).toMatchObject({ compliance: { state: 'accepted' }, complianceIssue: null })
  })
})

describe('the compliance state', () => {
  it('is the worst answer of any system', () => {
    expect(complianceCheck([]).state).toBe('none')
    expect(complianceCheck(null).state).toBe('none')
    expect(complianceCheck([{ type: 'TICKETBAI', status: 'FULFILLED' }]).state).toBe('accepted')
    expect(complianceCheck([{ type: 'TICKETBAI', status: 'CANCELLED' }]).state).toBe('accepted')
    expect(complianceCheck([{ type: 'SII', status: 'FULFILLED_NEEDS_FIX' }]).state).toBe('needs_fix')
    expect(complianceCheck([{ type: 'TICKETBAI', status: 'NOT_SUBMITTED' }]).state).toBe('pending')
    expect(complianceCheck([{ type: 'TICKETBAI', status: 'IN_PROGRESS' }, { type: 'X', status: 'REJECTED' }]).state).toBe('rejected')
  })

  it('makes a charge failed on the admin list when a tax system rejected any of its invoices', () => {
    const base = { chargeId: 'ch_1', stripeInvoiceId: 'in_1', customerId: null, currency: 'eur', amount: 100, rate: { rate: 1, source: 'none' as const, date: DAY }, status: 'issued' as const }
    expect(adminOutcome({ ...base, compliance: { state: 'accepted', systems: [] } })).toBe('done')
    expect(adminOutcome({ ...base, compliance: { state: 'pending', systems: [] } })).toBe('waiting')
    expect(adminOutcome({ ...base, correctives: { re_1: { status: 'issued', amount: 100, compliance: { state: 'rejected', systems: [] } } } })).toBe('failed')
    expect(adminOutcome({ ...base, status: 'failed' })).toBe('failed')
  })
})

describe('configuration', () => {
  const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv

  it('is off without a key and a company, and refuses a live key unless allowed', () => {
    expect(beelConfig(env({}))).toBeNull()
    expect(beelConfig(env({ BEEL_API_KEY: 'beel_sk_test_x', BEEL_COMPANY_ID: 'c1' }))).toEqual({ apiKey: 'beel_sk_test_x', companyId: 'c1' })
    expect(() => beelConfig(env({ BEEL_API_KEY: 'beel_sk_live_x', BEEL_COMPANY_ID: 'c1' }))).toThrow('BEEL_ALLOW_LIVE')
    expect(beelConfig(env({ BEEL_API_KEY: 'beel_sk_live_x', BEEL_COMPANY_ID: 'c1', BEEL_ALLOW_LIVE: 'true' }))).toMatchObject({ companyId: 'c1' })
  })
})
