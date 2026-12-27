/**
 * Every paid Stripe charge gets a TicketBAI invoice through Verifacti, and
 * every refund an accepted corrective (src/lib/billing/invoicing). Stripe,
 * Verifacti and Firestore are test doubles here: nothing reaches any of them.
 */
import { createHmac } from 'node:crypto'
import type Stripe from 'stripe'

type Json = Record<string, any>


/** An in-memory Firestore with what this code uses: get, set, dotted update, transactions, where ==/array-contains. */
class MemoryFirestore {
  readonly docs = new Map<string, Json>()
  private apply(prev: Json, patch: Json, dotted: boolean): Json {
    const next: Json = JSON.parse(JSON.stringify(prev))
    for (const [key, value] of Object.entries(patch)) {
      const path = dotted ? key.split('.') : [key]
      let target = next
      for (const part of path.slice(0, -1)) {
        target[part] = target[part] ?? {}
        target = target[part]
      }
      const leaf = path[path.length - 1]
      const op = (value as Json | null)?.__op
      if (op === 'delete') delete target[leaf]
      else if (op === 'union') target[leaf] = [...new Set([...(target[leaf] ?? []), ...(value as Json).v])]
      else if (op === 'inc') target[leaf] = (target[leaf] ?? 0) + (value as Json).n
      else target[leaf] = value === undefined ? undefined : JSON.parse(JSON.stringify(value))
    }
    return next
  }
  doc(name: string, id: string) {
    const key = `${name}/${id}`
    return {
      id,
      key,
      get: async () => ({ id, exists: this.docs.has(key), data: () => this.docs.get(key) }),
      set: async (data: Json, opts?: { merge?: boolean }) => {
        this.docs.set(key, this.apply(opts?.merge ? (this.docs.get(key) ?? {}) : {}, data, false))
      },
      update: async (patch: Json) => {
        const prev = this.docs.get(key)
        if (!prev) throw new Error(`no document ${key}`)
        this.docs.set(key, this.apply(prev, patch, true))
      },
    }
  }
  collection(name: string) {
    const query = (pred: (d: Json) => boolean, max = Infinity) => ({
      limit: (n: number) => query(pred, n),
      get: async () => ({
        docs: [...this.docs.entries()]
          .filter(([k, d]) => k.startsWith(`${name}/`) && pred(d))
          .slice(0, max)
          .map(([k, d]) => ({ id: k.slice(name.length + 1), data: () => d, ref: this.doc(name, k.slice(name.length + 1)) })),
      }),
    })
    return {
      doc: (id: string) => this.doc(name, id),
      where: (field: string, op: string, value: unknown) =>
        query((d) => (op === 'array-contains' ? (d[field] ?? []).includes(value) : d[field] === value)),
    }
  }
  async runTransaction<T>(fn: (tx: Json) => Promise<T>): Promise<T> {
    const writes: Array<() => Promise<void>> = []
    const tx = {
      get: (ref: ReturnType<MemoryFirestore['doc']>) => ref.get(),
      set: (ref: ReturnType<MemoryFirestore['doc']>, data: Json) => writes.push(() => ref.set(data)),
      update: (ref: ReturnType<MemoryFirestore['doc']>, data: Json) => writes.push(() => ref.update(data)),
    }
    const result = await fn(tx)
    for (const w of writes) await w()
    return result
  }
}

let db: MemoryFirestore
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => 'now',
    delete: () => ({ __op: 'delete' }),
    arrayUnion: (...v: unknown[]) => ({ __op: 'union', v }),
    increment: (n: number) => ({ __op: 'inc', n }),
  },
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/log', () => ({ log: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }))

import { eurRateForCharge, ecbEurPer, parseEcbXml, toEur, formatOriginal } from '@/lib/billing/invoicing/exchange-rate'
import { FOREIGN_VAT_AS_SPANISH_NOTE, invoiceTotals, planCorrective, planInvoice, type ChargeFacts, type InvoiceLine } from '@/lib/billing/invoicing/invoice-plan'
import {
  createBody,
  parseWebhookBody,
  recordState,
  spanishDate,
  validWebhookSignature,
  verifactiConfig,
  verifactiProvider,
  VerifactiError,
  type TicketbaiProvider,
} from '@/lib/billing/invoicing/verifacti'
import {
  applyProviderStatuses,
  cancelChargeInvoice,
  chargeOutcome,
  customerTaxDocument,
  reconcileSince,
  reconcileTicketbaiInvoices,
  syncChargeInvoices,
  taxDocumentsForCustomer,
  ticketbaiCustomerDocuments,
  type ChargeInvoiceRecord,
} from '@/lib/billing/invoicing/ticketbai-invoicing'
import { backfillTicketbaiInvoices, type BackfillResult } from '@/lib/billing/invoicing/ticketbai-backfill'
import { invoiceHeldChargeAsSpanishVat } from '@/lib/billing/invoicing/foreign-vat-as-spanish'
import { renderInvoicePdf } from '@/lib/billing/invoicing/invoice-pdf'
import { renderTaxDocumentEmail } from '@/lib/billing/invoicing/tax-document-email'
import { log } from '@/lib/log'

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


const spainAddress = { line1: 'Calle Mayor 1', line2: null, postalCode: '48001', city: 'Bilbao', state: 'Bizkaia', country: 'ES' }
const line = (taxes: ChargeFacts['lines'][number]['taxes'], amount = 1900) => ({
  description: '1 × Pro (at $19.00 / month)',
  quantity: 1,
  amount,
  discount: 0,
  taxInclusive: false,
  taxes,
})
const ES_VAT = [{ amount: 399, taxableAmount: 1900, percentage: 21, country: 'ES', taxabilityReason: 'standard_rated' }]
const NONE = (country: string, reason = 'not_collecting') => [{ amount: 0, taxableAmount: 1900, percentage: 0, country, taxabilityReason: reason }]
const facts = (over: Partial<ChargeFacts> = {}): ChargeFacts => ({
  chargeId: 'ch_1',
  stripeInvoiceId: 'in_1',
  currency: 'eur',
  amount: 2299,
  created: CREATED,
  rate: { rate: 1, source: 'none', date: DAY },
  buyer: { name: 'Ana López', email: 'ana@example.com', address: spainAddress, taxIds: [] },
  lines: [line(ES_VAT)],
  ...over,
})

describe('the invoice plan', () => {
  it('invoices an unidentified Spanish consumer on a simplified invoice at 21 % VAT', () => {
    const plan = planInvoice(facts())
    expect(plan).toMatchObject({ kind: 'issue', type: 'simplified', buyer: { id: null }, lines: [{ description: '1 × Pro', base: 19, percentage: 21, notSubject: false }], note: null })
  })

  it('names a Spanish business by its NIF on a full invoice', () => {
    const plan = planInvoice(facts({ buyer: { name: 'Acme SL', email: null, address: null, taxIds: [{ type: 'eu_vat', value: 'ESA15022510' }] } }))
    expect(plan).toMatchObject({ kind: 'issue', type: 'full', buyer: { name: 'Acme SL', id: { kind: 'nif', nif: 'A15022510' } } })
  })

  it('invoices a buyer outside the EU without an ID on a simplified invoice, not subject (RL)', () => {
    const plan = planInvoice(facts({ buyer: { name: null, email: null, address: { ...spainAddress, country: 'US' }, taxIds: [] }, lines: [line(NONE('US'))] }))
    expect(plan).toMatchObject({ kind: 'issue', type: 'simplified', lines: [{ base: 19, percentage: 0, notSubject: true }] })
  })

  it('invoices an EU business under reverse charge as not subject, named by its VAT number', () => {
    const plan = planInvoice(
      facts({
        buyer: { name: 'Tech Ltd', email: null, address: { ...spainAddress, country: 'IE' }, taxIds: [{ type: 'eu_vat', value: 'IE6388047V' }] },
        lines: [line(NONE('IE', 'reverse_charge'))],
      })
    )
    expect(plan).toMatchObject({ kind: 'issue', type: 'full', buyer: { id: { kind: 'eu_vat', number: 'IE6388047V', country: 'IE' } }, lines: [{ notSubject: true }] })
  })

  it('converts to euros at the charge rate, with a note of the original charge', () => {
    const plan = planInvoice(facts({ currency: 'usd', rate: { rate: 0.925, source: 'stripe', date: DAY } }))
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(plan.lines[0].base).toBe(17.58)
    expect(plan.note).toBe('Original charge: 22.99 USD. Exchange rate: 1 USD = 0.925000 EUR (Stripe, 2026-12-01).')
  })

  it('converts the charge once, so the invoice total is the whole charge in euros to the cent', () => {
    // Converting base and VAT apart and rounding each came to 19.54 here, and to 19.98 in yen.
    const usd = planInvoice(facts({ currency: 'usd', rate: { rate: 0.8502, source: 'stripe', date: DAY } }))
    if (usd.kind !== 'issue') throw new Error(usd.detail)
    expect(usd.lines).toEqual([{ description: '1 × Pro', base: 16.16, percentage: 21, notSubject: false, tax: 3.39 }])
    expect(invoiceTotals(usd.lines).total).toBe(toEur(2299, 'usd', 0.8502))
    expect(invoiceTotals(usd.lines).total).toBe(19.55)

    const jpyVat = [{ amount: 630, taxableAmount: 3000, percentage: 21, country: 'ES', taxabilityReason: 'standard_rated' }]
    const jpy = planInvoice(facts({ currency: 'jpy', amount: 3630, rate: { rate: 0.005502, source: 'stripe', date: DAY }, lines: [line(jpyVat, 3000)] }))
    if (jpy.kind !== 'issue') throw new Error(jpy.detail)
    expect(jpy.lines[0]).toMatchObject({ base: 16.5, tax: 3.47 })
    expect(invoiceTotals(jpy.lines).total).toBe(19.97)
  })

  it('spreads the converted charge over several lines so they add up to it, not subject lines included', () => {
    const vat = (n: number) => [{ amount: n, taxableAmount: null, percentage: 21, country: 'ES', taxabilityReason: 'standard_rated' }]
    const rate = { rate: 0.8502, source: 'stripe' as const, date: DAY }
    const plan = planInvoice(facts({ currency: 'usd', amount: 2299 * 3, rate, lines: [line(vat(399)), line(vat(399)), line(vat(399))] }))
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(invoiceTotals(plan.lines).total).toBe(toEur(2299 * 3, 'usd', 0.8502))

    const us = { name: null, email: null, address: { ...spainAddress, country: 'US' }, taxIds: [] }
    const rl = planInvoice(facts({ currency: 'usd', amount: 1901, rate, buyer: us, lines: [line(NONE('US'), 1901)] }))
    if (rl.kind !== 'issue') throw new Error(rl.detail)
    expect(rl.lines[0]).toMatchObject({ base: toEur(1901, 'usd', 0.8502), tax: 0, notSubject: true })
  })

  // A plan change paid in part from the customer balance: a credit for the unused time with its VAT
  // credited back (negative tax), the new plan at 50 % off, and $1.25 of balance applied.
  const usdVat = (amount: number, taxableAmount: number, percentage = 21, country = 'ES') => [
    { amount, taxableAmount, percentage, country, taxabilityReason: 'standard_rated' },
  ]
  const planChange = (country = 'ES', percentage = 21, taxes = [-18, 1890]) =>
    facts({
      currency: 'usd',
      amount: 10662,
      rate: { rate: 0.8615, source: 'stripe', date: DAY },
      buyer: { name: null, email: null, address: { ...spainAddress, country }, taxIds: [] },
      lines: [
        { ...line(usdVat(taxes[0], -85, percentage, country), -85), description: 'Unused time on Antwork Pro (with $4.00 off) after 10 Dec 2026' },
        { ...line(usdVat(taxes[1], 9000, percentage, country), 9000), description: '1 × Antwork Pro (at $180.00 / year)', discount: 9000 },
      ],
    })

  it('reads the VAT credited back on an unused-time line as VAT, not as a sale without tax', () => {
    const plan = planInvoice(planChange())
    if (plan.kind !== 'issue') throw new Error(plan.detail)
    expect(plan).toMatchObject({
      type: 'simplified',
      lines: [
        { description: 'Unused time on Antwork Pro (with $4.00 off) after 10 Dec 2026', percentage: 21, notSubject: false },
        { description: '1 × Antwork Pro (discount applied)', percentage: 21, notSubject: false },
      ],
    })
    expect(plan.lines[0].base).toBeLessThan(0)
    const totals = invoiceTotals(plan.lines)
    // What Stripe invoiced, $89.15 + $18.72 VAT = $107.87, in euros: the balance applied is a payment, not a discount.
    expect(totals.total).toBe(toEur(10787, 'usd', 0.8615))
    expect(totals.vat).toEqual([{ percentage: 21, base: toEur(8915, 'usd', 0.8615), tax: toEur(1872, 'usd', 0.8615) }])
    expect(plan.note).toBe('Original charge: 106.62 USD. Exchange rate: 1 USD = 0.861500 EUR (Stripe, 2026-12-01).')
    expect(createBody({ series: 'S', number: '2026-000001', issueDate: '01-12-2026', operationDate: null, type: plan.type, buyer: plan.buyer, lines: plan.lines })).toMatchObject({
      descripcion: '1 × Antwork Pro (discount applied)',
      desglose_iva: [{ base_imponible: '76.80', tipo_impositivo: '21', cuota_impuesto: '16.13' }],
      importe_total: '92.93',
    })
  })

  it('holds a plan change taxed in another EU country as OSS VAT, its credit line included', () => {
    expect(planInvoice(planChange('AT', 20, [-17, 1800]))).toMatchObject({ kind: 'needs_attention', reason: 'other_eu_vat' })
  })

  describe("with another EU country's VAT invoiced as Spanish VAT (an admin's option)", () => {
    const asSpanish = { foreignEuVatAsSpanish: true }
    const cents = (n: number) => Math.round(n * 100)

    it('splits each line at 21 % from its amount with tax, so the total is the charge to the cent (DE 19 %)', () => {
      const de = [{ amount: 361, taxableAmount: 1900, percentage: 19, country: 'DE', taxabilityReason: 'standard_rated' }]
      const charge = facts({ amount: 2261, buyer: { name: null, email: 'a@example.com', address: { ...spainAddress, country: 'DE' }, taxIds: [] }, lines: [line(de)] })
      const plan = planInvoice(charge, asSpanish)
      if (plan.kind !== 'issue') throw new Error(plan.detail)
      expect(plan.type).toBe('simplified')
      // 22.61 / 1.21 = 18.686: the base to the cent, and the VAT the rest.
      expect(plan.lines).toEqual([{ description: '1 × Pro', base: 18.69, percentage: 21, notSubject: false, tax: 3.92 }])
      expect(invoiceTotals(plan.lines).total).toBe(22.61)
      expect(plan.note).toBe(FOREIGN_VAT_AS_SPANISH_NOTE)
      expect(plan.note).toBe('Charged with the VAT of another EU Member State; invoiced with Spanish VAT (21%) on the same total.')
      expect(createBody({ series: 'S', number: '2026-000001', issueDate: '01-12-2026', operationDate: null, type: plan.type, buyer: plan.buyer, lines: plan.lines })).toMatchObject({
        simplificada: true,
        desglose_iva: [{ base_imponible: '18.69', tipo_impositivo: '21', cuota_impuesto: '3.92' }],
        importe_total: '22.61',
      })
      expect(createBody({ series: 'S', number: '2026-000001', issueDate: '01-12-2026', operationDate: null, type: plan.type, buyer: plan.buyer, lines: plan.lines })).not.toHaveProperty('no_sujeta')
    })

    it('handles a credit line the same way, in another currency, with the exchange-rate note (AT 20 %)', () => {
      const charge = planChange('AT', 20, [-17, 1800])
      const plan = planInvoice(charge, asSpanish)
      if (plan.kind !== 'issue') throw new Error(plan.detail)
      expect(plan.lines.map((l) => [l.percentage, l.notSubject])).toEqual([[21, false], [21, false]])
      // The credit: -$0.85 - $0.17 = -$1.02; the plan: $90.00 + $18.00 = $108.00. Together $106.98, in euros.
      const [credit, sold] = plan.lines
      expect(credit.base).toBeLessThan(0)
      expect(credit.tax!).toBeLessThan(0)
      expect(cents(credit.base + credit.tax!)).toBe(cents(toEur(-102, 'usd', 0.8615)))
      expect(cents(credit.base)).toBe(-Math.round(cents(toEur(102, 'usd', 0.8615)) / 1.21))
      const totals = invoiceTotals(plan.lines)
      expect(totals.total).toBe(toEur(10698, 'usd', 0.8615))
      expect(cents(sold.base + sold.tax!) + cents(credit.base + credit.tax!)).toBe(cents(totals.total))
      expect(totals.vat).toHaveLength(1)
      expect(cents(totals.vat[0].base + totals.vat[0].tax)).toBe(cents(totals.total))
      expect(plan.note).toBe(`${FOREIGN_VAT_AS_SPANISH_NOTE} Original charge: 106.62 USD. Exchange rate: 1 USD = 0.861500 EUR (Stripe, 2026-12-01).`)
    })

    it('totals what was charged whatever the amount, line by line', () => {
      for (const [percentage, country] of [[19, 'DE'], [20, 'AT'], [25, 'SE'], [27, 'HU']] as const) {
        for (const net of [99, 1900, 1901, 2999, 18000]) {
          const tax = Math.round((net * percentage) / 100)
          const taxes = (n: number) => [{ amount: n, taxableAmount: null, percentage, country, taxabilityReason: 'standard_rated' }]
          const lines = [line(taxes(-Math.round(tax / 3)), -Math.round(net / 3)), line(taxes(tax), net)]
          const gross = lines.reduce((sum, l) => sum + l.amount + l.taxes[0].amount, 0)
          const plan = planInvoice(facts({ amount: gross, lines }), asSpanish)
          if (plan.kind !== 'issue') throw new Error(plan.detail)
          expect(cents(invoiceTotals(plan.lines).total)).toBe(gross)
          expect(plan.lines.map((l) => cents(l.base) + cents(l.tax!))).toEqual(lines.map((l) => l.amount + l.taxes[0].amount))
        }
      }
    })

    it('names a buyer with a VAT number on a full invoice, as for any other charge', () => {
      const de = [{ amount: 361, taxableAmount: 1900, percentage: 19, country: 'DE', taxabilityReason: 'standard_rated' }]
      const buyer = { name: 'Beispiel GmbH', email: null, address: { ...spainAddress, country: 'DE' }, taxIds: [{ type: 'eu_vat', value: 'DE123456789' }] }
      expect(planInvoice(facts({ buyer, lines: [line(de)] }), asSpanish)).toMatchObject({ kind: 'issue', type: 'full', buyer: { id: { kind: 'eu_vat', country: 'DE' } }, lines: [{ percentage: 21 }] })
    })

    it('changes nothing for a charge planned any other way, and still holds what it would not guess', () => {
      expect(planInvoice(facts(), asSpanish)).toEqual(planInvoice(facts()))
      expect(planInvoice(planChange(), asSpanish)).toEqual(planInvoice(planChange()))
      expect(planInvoice(facts({ lines: [line(NONE('ES'))] }), asSpanish)).toMatchObject({ kind: 'needs_attention', reason: 'spanish_sale_without_tax' })
      const de = [{ amount: 9500, taxableAmount: 50000, percentage: 19, country: 'DE', taxabilityReason: 'standard_rated' }]
      expect(planInvoice(facts({ lines: [line(de, 50000)] }), asSpanish)).toMatchObject({ kind: 'needs_attention', reason: 'simplified_over_limit' })
    })
  })

  it('leaves for an admin what it will not guess, and spends no number on it', () => {
    const de = [{ amount: 361, taxableAmount: 1900, percentage: 19, country: 'DE', taxabilityReason: 'standard_rated' }]
    expect(planInvoice(facts({ lines: [line(de)] }))).toMatchObject({ kind: 'needs_attention', reason: 'other_eu_vat' })
    expect(planInvoice(facts({ lines: [line(NONE('ES'))] }))).toMatchObject({ kind: 'needs_attention', reason: 'spanish_sale_without_tax' })
    expect(planInvoice(facts({ buyer: { name: null, email: null, address: null, taxIds: [{ type: 'es_cif', value: 'B1' }] } }))).toMatchObject({ reason: 'incomplete_recipient' })
    expect(planInvoice(facts({ lines: [line(ES_VAT, 50000)] }))).toMatchObject({ reason: 'simplified_over_limit' })
    expect(planInvoice(facts({ buyer: { name: 'X', email: null, address: { ...spainAddress, country: 'IE' }, taxIds: [] }, lines: [line(NONE('IE', 'reverse_charge'))] }))).toMatchObject({
      reason: 'unidentified_buyer_reverse_charge',
    })
  })

  it('corrects refunds by differences, partial ones adding up to the invoice to the cent', () => {
    const lines: InvoiceLine[] = [{ description: '1 × Pro', base: 10, percentage: 21, notSubject: false }]
    const original = { type: 'full' as const, lines, amount: 1210, currency: 'eur', rate: { rate: 1, source: 'none' as const, date: DAY } }
    const full = planCorrective(original, 0, { refundId: 're_1', amount: 1210, created: CREATED })
    expect(full).toMatchObject({ kind: 'issue', code: 'R1', full: true, lines: [{ description: 'Refund - 1 × Pro', base: -10 }] })
    const a = planCorrective(original, 0, { refundId: 're_a', amount: 403, created: CREATED })
    const b = planCorrective(original, 403, { refundId: 're_b', amount: 403, created: CREATED })
    const c = planCorrective(original, 806, { refundId: 're_c', amount: 404, created: CREATED })
    const bases = [a, b, c].map((p) => (p.kind === 'issue' ? p.lines[0].base : NaN))
    expect(bases.reduce((s, n) => s + n, 0)).toBeCloseTo(-10, 10)
    expect(planCorrective(original, 806, { refundId: 're_d', amount: 405, created: CREATED })).toMatchObject({ kind: 'over_refund' })
    expect(planCorrective({ ...original, type: 'simplified' }, 0, { refundId: 're_e', amount: 100, created: CREATED })).toMatchObject({ code: 'R5', full: false })
  })

  it('nets a converted invoice to exactly zero on a full refund, and on partial ones that add up to it', () => {
    const vat = (n: number) => [{ amount: n, taxableAmount: null, percentage: 21, country: 'ES', taxabilityReason: 'standard_rated' }]
    const rate = { rate: 0.8502, source: 'stripe' as const, date: DAY }
    for (const charge of [
      facts({ currency: 'usd', rate }),
      facts({ currency: 'usd', amount: 2299 * 2 + 1210, rate, lines: [line(vat(399)), line(vat(399)), line(vat(210), 1000)] }),
      facts({ currency: 'jpy', amount: 3630, rate: { rate: 0.005502, source: 'stripe', date: DAY }, lines: [line(vat(630), 3000)] }),
      planChange(),
    ]) {
      const plan = planInvoice(charge)
      if (plan.kind !== 'issue') throw new Error(plan.detail)
      const invoice = invoiceTotals(plan.lines)
      const original = { type: plan.type, lines: plan.lines, amount: charge.amount, currency: charge.currency, rate: charge.rate }
      const cents = (n: number) => Math.round(n * 100)
      const nets = (correctives: ReturnType<typeof planCorrective>[]) => {
        const totals = correctives.map((c) => {
          if (c.kind !== 'issue') throw new Error(c.detail)
          return invoiceTotals(c.lines)
        })
        expect(cents(invoice.total) + totals.reduce((s, t) => s + cents(t.total), 0)).toBe(0)
        for (const [i, line] of invoice.lines.entries()) {
          expect(cents(line.base) + totals.reduce((s, t) => s + cents(t.lines[i].base), 0)).toBe(0)
          expect(cents(line.tax) + totals.reduce((s, t) => s + cents(t.lines[i].tax), 0)).toBe(0)
        }
      }

      const full = planCorrective(original, 0, { refundId: 're_1', amount: charge.amount, created: CREATED })
      expect(full).toMatchObject({ full: true })
      nets([full])

      const third = Math.floor(charge.amount / 3)
      const pieces = [third, third, charge.amount - 2 * third]
      let before = 0
      nets(
        pieces.map((amount, i) => {
          const c = planCorrective(original, before, { refundId: `re_${i}`, amount, created: CREATED })
          before += amount
          return c
        })
      )
    }
  })
})

describe('the Verifacti body', () => {
  const doc = (over: Json = {}) => ({
    series: 'F',
    number: '2026-000001',
    issueDate: '10-12-2026',
    operationDate: '10-12-2026',
    type: 'full' as const,
    buyer: { name: 'Empresa de ejemplo SL', email: null, address: null, id: { kind: 'nif' as const, nif: 'A15022510' } },
    lines: [{ description: 'Antwork Pro', base: 10, percentage: 21, notSubject: false }],
    corrects: null,
    ...over,
  })

  it('matches the full invoice the sandbox accepted (case 1)', () => {
    expect(createBody(doc())).toEqual({
      serie: 'F',
      numero: '2026-000001',
      fecha_expedicion: '10-12-2026',
      descripcion: 'Antwork Pro',
      simplificada: false,
      nombre: 'Empresa de ejemplo SL',
      nif: 'A15022510',
      tipo_operacion: 'servicios',
      lineas: [{ descripcion: 'Antwork Pro', cantidad: '1', importe_unitario: '10.00', importe_total: '12.10' }],
      desglose_iva: [{ base_imponible: '10.00', tipo_impositivo: '21', cuota_impuesto: '2.10' }],
      importe_total: '12.10',
    })
  })

  it('sends a non-EU simplified sale as not subject RL with no VAT breakdown (case 3a)', () => {
    const body = createBody(doc({ type: 'simplified', buyer: { name: null, email: null, address: null, id: null }, lines: [{ description: 'Antwork Pro', base: 10, percentage: 0, notSubject: true }] }))
    expect(body).toMatchObject({ simplificada: true, no_sujeta: { causa: 'RL', importe: '10.00' }, importe_total: '10.00' })
    expect(body).not.toHaveProperty('desglose_iva')
    expect(body).not.toHaveProperty('nif')
    expect(body).not.toHaveProperty('nombre')
  })

  it('names an EU business by id_otro type 02, never with the reverse-charge flag Verifacti drops (case 3b)', () => {
    const body = createBody(doc({ buyer: { name: 'Tech Ltd', email: null, address: null, id: { kind: 'eu_vat', number: 'IE6388047V', country: 'IE' } }, lines: [{ description: 'Antwork Pro', base: 10, percentage: 0, notSubject: true }] }))
    expect(body).toMatchObject({ nombre: 'Tech Ltd', id_otro: { codigo_pais: 'IE', id_type: '02', id: 'IE6388047V' }, no_sujeta: { causa: 'RL' } })
    expect(body).not.toHaveProperty('especial')
  })

  it('sends a corrective with negative amounts, R1/R5 type I, pointing at the original (cases 4 and 5)', () => {
    const body = createBody(
      doc({
        series: 'R',
        operationDate: '09-12-2026',
        lines: [{ description: 'Refund - Antwork Pro', base: -5, percentage: 21, notSubject: false }],
        corrects: { code: 'R1', series: 'F', number: '2026-000001', issueDate: '09-12-2026' },
      })
    )
    expect(body).toMatchObject({
      fecha_operacion: '09-12-2026',
      lineas: [{ importe_unitario: '-5.00', importe_total: '-6.05' }],
      desglose_iva: [{ base_imponible: '-5.00', cuota_impuesto: '-1.05' }],
      importe_total: '-6.05',
      rectificativa: { codigo: 'R1', tipo: 'I' },
      rectificadas_sustituidas: [{ serie: 'F', numero: '2026-000001', fecha_expedicion: '09-12-2026' }],
    })
  })

  it('totals several lines and rates the same way for the body and the PDF', () => {
    const totals = invoiceTotals([
      { description: 'a', base: 10.01, percentage: 21, notSubject: false },
      { description: 'b', base: 5.55, percentage: 21, notSubject: false },
      { description: 'c', base: 3, percentage: 10, notSubject: false },
    ])
    expect(totals.vat).toEqual([{ percentage: 21, base: 15.56, tax: 3.27 }, { percentage: 10, base: 3, tax: 0.3 }])
    expect(totals.total).toBe(22.13)
  })

  it('reads Verifacti states as ours, an unknown one as still pending', () => {
    expect(['Pendiente', 'Correcto', 'Aceptado con errores', 'Incorrecto', 'Duplicado', 'Anulada', 'Error servidor Hacienda', 'Nuevo'].map(recordState)).toEqual([
      'pending', 'accepted', 'accepted_with_errors', 'rejected', 'rejected', 'cancelled', 'pending', 'pending',
    ])
  })

  it('dates in Spanish time', () => {
    expect(spanishDate(new Date('2026-12-31T23:30:00Z'))).toBe('01-01-2027')
  })
})

describe('the Verifacti config', () => {
  it('is off by default, and on with the switch and a key', () => {
    expect(verifactiConfig({} as NodeJS.ProcessEnv)).toBeNull()
    expect(verifactiConfig({ VERIFACTI_API_KEY: 'vf_test_x' } as unknown as NodeJS.ProcessEnv)).toBeNull()
    expect(verifactiConfig({ TICKETBAI_INVOICING: 'on', VERIFACTI_API_KEY: 'vf_test_x', VERIFACTI_SERIES_PREFIX: 'd-' } as unknown as NodeJS.ProcessEnv)).toMatchObject({
      live: false,
      seriesPrefix: 'D',
      baseUrl: 'https://api.verifacti.com',
    })
  })

  it('refuses a live key unless it is explicitly allowed', () => {
    const env = { TICKETBAI_INVOICING: 'on', VERIFACTI_API_KEY: 'vf_prod_x' } as unknown as NodeJS.ProcessEnv
    expect(() => verifactiConfig(env)).toThrow(/VERIFACTI_ALLOW_LIVE/)
    expect(verifactiConfig({ ...env, VERIFACTI_ALLOW_LIVE: 'true' })).toMatchObject({ live: true })
  })

  it('keeps the documents from customers unless TICKETBAI_CUSTOMER_DOCUMENTS is on', () => {
    expect(ticketbaiCustomerDocuments({} as NodeJS.ProcessEnv)).toBe(false)
    expect(ticketbaiCustomerDocuments({ TICKETBAI_CUSTOMER_DOCUMENTS: 'true' } as unknown as NodeJS.ProcessEnv)).toBe(false)
    expect(ticketbaiCustomerDocuments({ TICKETBAI_CUSTOMER_DOCUMENTS: ' on ' } as unknown as NodeJS.ProcessEnv)).toBe(true)
  })
})

describe('the Verifacti client', () => {
  it('sends the key, the idempotency key and the body, and reads the record back', async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ uuid: 'u1', tbai: 'TBAI-1', url: 'https://batuz.eus/QRTBAI/?id=1', qr: 'aGk=', estado: 'Pendiente' }), { status: 200 }))
    const provider = verifactiProvider({ apiKey: 'vf_test_k', baseUrl: 'https://api.test', seriesPrefix: '', live: false }, fetchMock as unknown as typeof fetch)
    expect(await provider.create({ serie: 'F' }, 'antwork-ch_1-10-12-2026')).toEqual({ uuid: 'u1', tbai: 'TBAI-1', url: 'https://batuz.eus/QRTBAI/?id=1', qr: 'aGk=', state: 'pending' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.test/ticketbai/create')
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer vf_test_k', 'Idempotency-Key': 'antwork-ch_1-10-12-2026' })
  })

  it('answers null for an invoice it does not have, and a typed error otherwise', async () => {
    const answers = [new Response(JSON.stringify({ error: 'Factura no encontrada' }), { status: 404 }), new Response(JSON.stringify({ error: 'bad' }), { status: 422 })]
    const provider = verifactiProvider({ apiKey: 'k', baseUrl: 'https://api.test', seriesPrefix: '', live: false }, (async () => answers.shift()!) as unknown as typeof fetch)
    expect(await provider.find({ series: 'F', number: '1', issueDate: '10-12-2026' })).toBeNull()
    await expect(provider.create({}, 'k')).rejects.toMatchObject({ status: 422, retryable: false })
  })
})

describe('the Verifacti webhook', () => {
  it('accepts only a body signed with the secret', () => {
    const body = JSON.stringify([{ uuid: 'u1', estado: 'Correcto', tbai: 'TBAI-1' }])
    const sig = createHmac('sha256', 's3cret').update(body).digest('hex')
    expect(validWebhookSignature(body, sig, 's3cret')).toBe(true)
    expect(validWebhookSignature(body, sig, 'other')).toBe(false)
    expect(validWebhookSignature(`${body} `, sig, 's3cret')).toBe(false)
    expect(validWebhookSignature(body, null, 's3cret')).toBe(false)
    expect(parseWebhookBody(body)).toEqual([{ uuid: 'u1', state: 'accepted', tbai: 'TBAI-1', url: null, error: null }])
    expect(parseWebhookBody('nope')).toEqual([])
  })
})

const QR = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='

describe('issuing through Verifacti', () => {
  const TODAY = new Date('2026-12-10T10:00:00Z')
  let now: Date
  let refunds: Array<Partial<Stripe.Refund>>
  let buyer: Json
  let taxes: Json
  let chargeAmount: number
  /** What `charges.list` answers, newest first as Stripe does. */
  let listed: Json[]
  const at = (time: string) => Date.parse(time) / 1000
  const paid = (id: string, created: number, over: Json = {}) => ({ id, status: 'succeeded', paid: true, amount: 1210, currency: 'eur', created, customer: 'cus_1', payment_intent: `pi_${id}`, billing_details: {}, ...over })
  const stripe = {
    charges: {
      retrieve: jest.fn(async (id: string) => ({ id, status: 'succeeded', amount: chargeAmount, currency: 'eur', created: CREATED, customer: 'cus_1', payment_intent: 'pi_1', billing_details: {} })),
      list: jest.fn((_params?: Json) => (async function* () { yield* listed })()),
    },
    customers: { retrieve: jest.fn(async (id: string) => ({ id, preferred_locales: ['es-ES'], email: id === 'cus_ours' ? 'someone@polynode.co' : 'buyer@example.com' })) },
    invoicePayments: { list: jest.fn(async () => ({ data: [{ invoice: 'in_1' }] })) },
    invoices: {
      retrieve: jest.fn(async () => ({ id: 'in_1', customer_tax_ids: [], customer_address: { line1: 'Calle Mayor 1', line2: null, postal_code: '48001', city: 'Bilbao', state: 'Bizkaia', country: 'ES' }, ...buyer })),
      listLineItems: jest.fn(() => (async function* () { yield { description: 'Antwork Pro', quantity: 1, amount: 1000, discount_amounts: [], taxes: [taxes] } })()),
    },
    taxRates: { retrieve: jest.fn(async () => ({ id: 'txr_1', percentage: 21, effective_percentage: 21, country: 'ES' })) },
    refunds: { list: jest.fn(async () => ({ data: refunds })) },
  } as unknown as Stripe

  let calls: Array<{ op: string; body?: Json; key?: string; uuid?: string }>
  let failNext: Error | null
  let states: Map<string, string>
  let n: number
  const provider: TicketbaiProvider = {
    seriesPrefix: '',
    create: jest.fn(async (body: Json, key: string) => {
      calls.push({ op: 'create', body, key })
      if (failNext) {
        const e = failNext
        failNext = null
        throw e
      }
      const uuid = `u${++n}`
      states.set(uuid, 'Correcto')
      return { uuid, tbai: `TBAI-${n}`, url: `https://batuz.eus/QRTBAI/?id=${n}`, qr: QR, state: 'pending' as const }
    }),
    cancel: jest.fn(async (invoice, key) => {
      calls.push({ op: 'cancel', body: invoice, key })
      const uuid = `u${++n}`
      states.set(uuid, 'Anulada')
      return { uuid, tbai: `TBAI-${n}`, url: null, qr: null, state: 'pending' as const }
    }),
    status: jest.fn(async (uuid: string) => {
      calls.push({ op: 'status', uuid })
      return { state: recordState(states.get(uuid)), tbai: null, url: null, qr: null, error: states.get(uuid) === 'Incorrecto' ? 'Registro duplicado.' : null }
    }),
    find: jest.fn(async (invoice) => {
      calls.push({ op: 'find', body: invoice })
      return null
    }),
  }
  const email = jest.fn(async () => undefined)
  const deps = () => ({ provider, email, customerDocuments: true, settleMs: 0, now: () => now, ecb: { eurPer: async () => 1 } })
  const record = () => db.docs.get('ticketbai_invoices/ch_1') as ChargeInvoiceRecord
  const creates = () => calls.filter((c) => c.op === 'create')

  beforeEach(() => {
    db = new MemoryFirestore()
    now = TODAY
    refunds = []
    buyer = { customer_name: 'Empresa de ejemplo SL', customer_email: 'billing@example.com', customer_tax_ids: [{ type: 'eu_vat', value: 'ESA15022510' }] }
    taxes = { amount: 210, taxable_amount: 1000, tax_behavior: 'exclusive', taxability_reason: 'standard_rated', tax_rate_details: { tax_rate: 'txr_1' } }
    chargeAmount = 1210
    listed = [paid('ch_missing', at('2026-12-11T10:00:00Z'))]
    calls = []
    failNext = null
    states = new Map()
    n = 0
    email.mockClear()
  })

  it('reserves the number, sends it under the charge key, and emails it once accepted', async () => {
    expect(await syncChargeInvoices(stripe, 'ch_1', deps())).toEqual({ outcome: 'done', sent: 1 })
    expect(creates()).toHaveLength(1)
    expect(creates()[0]).toMatchObject({ key: 'antwork-ch_1-10-12-2026', body: { serie: 'F', numero: '2026-000001', nif: 'A15022510', importe_total: '12.10', fecha_operacion: '01-12-2026' } })
    expect(record().invoice).toMatchObject({ status: 'accepted', providerId: 'u1', tbai: 'TBAI-1', series: 'F', number: '2026-000001' })
    expect(record().locale).toBe('es')
    expect(record().rate).toEqual({ rate: 1, source: 'none', date: DAY })
    expect(email).toHaveBeenCalledTimes(1)
    expect(db.docs.get('ticketbai_counters/F-2026')).toMatchObject({ next: 2 })

    // Run again: nothing sent, nothing emailed twice.
    await syncChargeInvoices(stripe, 'ch_1', deps())
    expect(creates()).toHaveLength(1)
    expect(email).toHaveBeenCalledTimes(1)
  })

  it('emails nothing with customer documents off, and the invoice and its corrective are done', async () => {
    const off = () => ({ ...deps(), customerDocuments: false })
    expect(await syncChargeInvoices(stripe, 'ch_1', off())).toEqual({ outcome: 'done', sent: 1 })
    refunds = [{ id: 're_1', status: 'succeeded', amount: 1210, created: CREATED + 10 }]
    expect(await syncChargeInvoices(stripe, 'ch_1', off())).toEqual({ outcome: 'done', sent: 1 })
    expect(email).not.toHaveBeenCalled()
    expect(record().invoice).toMatchObject({ status: 'accepted', emailSkipped: true, emailedAt: null, emailError: null, emailClaimedAt: null })
    expect(record().correctives.re_1).toMatchObject({ status: 'accepted', emailSkipped: true, emailedAt: null, emailError: null })
    expect(record()).toMatchObject({ outcome: 'done', waitingSince: null })
    // Still registered and stored: both documents went to Verifacti.
    expect(creates().map((c) => c.body!.serie)).toEqual(['F', 'R'])

    // A skipped document stays skipped when the switch is turned on later.
    await syncChargeInvoices(stripe, 'ch_1', deps())
    expect(email).not.toHaveBeenCalled()
    expect(record().outcome).toBe('done')
  })

  it('does not email before Batuz accepts', async () => {
    states.set('u1', 'Pendiente')
    const provider2 = { ...provider, create: jest.fn(async () => ({ uuid: 'u1', tbai: null, url: null, qr: null, state: 'pending' as const })) }
    expect(await syncChargeInvoices(stripe, 'ch_1', { ...deps(), provider: provider2 })).toMatchObject({ outcome: 'waiting' })
    expect(email).not.toHaveBeenCalled()
    expect(record().waitingSince).toBe(TODAY.toISOString())
    // The webhook brings the answer: applied, then the charge carried on.
    await applyProviderStatuses(stripe, [{ uuid: 'u1', state: 'accepted', tbai: 'TBAI-x', url: null, error: null }], { ...deps(), provider: provider2 })
    expect(record().invoice).toMatchObject({ status: 'accepted', tbai: 'TBAI-x' })
    expect(email).toHaveBeenCalledTimes(1)
    expect(record().outcome).toBe('done')
  })

  it('numbers each series on its own, simplified invoices in S', async () => {
    buyer = { customer_name: null, customer_email: 'a@example.com', customer_tax_ids: [] }
    await syncChargeInvoices(stripe, 'ch_1', deps())
    await syncChargeInvoices(stripe, 'ch_2', deps())
    expect(creates().map((c) => `${c.body!.serie} ${c.body!.numero} ${c.body!.simplificada}`)).toEqual(['S 2026-000001 true', 'S 2026-000002 true'])
  })

  it('keeps the number of a failed call for its retry, under the same key the same day', async () => {
    failNext = new VerifactiError(503, 'down')
    await expect(syncChargeInvoices(stripe, 'ch_1', deps())).rejects.toThrow('down')
    expect(record().invoice).toMatchObject({ status: 'reserved', number: '2026-000001', lastError: 'down', attempts: 1 })
    expect(chargeOutcome(record())).toBe('failed')
    await syncChargeInvoices(stripe, 'ch_1', deps())
    expect(creates().map((c) => [c.body!.numero, c.key])).toEqual([
      ['2026-000001', 'antwork-ch_1-10-12-2026'],
      ['2026-000001', 'antwork-ch_1-10-12-2026'],
    ])
    expect(db.docs.get('ticketbai_counters/F-2026')).toMatchObject({ next: 2 })
  })

  it('on a later day, looks the number up before sending it again under today’s date', async () => {
    failNext = new VerifactiError(0, 'timeout')
    await expect(syncChargeInvoices(stripe, 'ch_1', deps())).rejects.toThrow('timeout')
    now = new Date('2026-12-11T10:00:00Z')
    await syncChargeInvoices(stripe, 'ch_1', deps())
    expect(calls.find((c) => c.op === 'find')).toMatchObject({ body: { series: 'F', number: '2026-000001', issueDate: '10-12-2026' } })
    expect(creates()[1]).toMatchObject({ key: 'antwork-ch_1-11-12-2026', body: { numero: '2026-000001', fecha_expedicion: '11-12-2026' } })
  })

  it('adopts the invoice Verifacti already has instead of sending it twice', async () => {
    failNext = new VerifactiError(0, 'timeout')
    await expect(syncChargeInvoices(stripe, 'ch_1', deps())).rejects.toThrow()
    now = new Date('2026-12-11T10:00:00Z')
    const found = { ...provider, find: jest.fn(async () => ({ state: 'accepted' as const, tbai: 'TBAI-old', url: 'u', qr: null, error: null })) }
    await syncChargeInvoices(stripe, 'ch_1', { ...deps(), provider: found })
    expect(creates()).toHaveLength(1)
    expect(record().invoice).toMatchObject({ status: 'accepted', tbai: 'TBAI-old', issueDate: '10-12-2026' })
  })

  it('leaves a charge it will not invoice for an admin, spending no number', async () => {
    taxes = { ...taxes, tax_rate_details: { tax_rate: 'txr_de' } }
    ;(stripe.taxRates.retrieve as jest.Mock).mockResolvedValueOnce({ id: 'txr_de', percentage: 19, country: 'DE' })
    expect(await syncChargeInvoices(stripe, 'ch_1', deps())).toEqual({ outcome: 'needs_attention', sent: 0 })
    expect(creates()).toHaveLength(0)
    expect(db.docs.has('ticketbai_counters/F-2026')).toBe(false)
    expect(record().needsAttention).toMatchObject({ reason: 'other_eu_vat' })
  })

  it('corrects a full refund with an R1 in series R, and partial ones against what is left', async () => {
    await syncChargeInvoices(stripe, 'ch_1', deps())
    refunds = [{ id: 're_1', status: 'succeeded', amount: 605, created: CREATED + 10 }]
    await syncChargeInvoices(stripe, 'ch_1', deps())
    refunds.push({ id: 're_2', status: 'succeeded', amount: 605, created: CREATED + 20 })
    await syncChargeInvoices(stripe, 'ch_1', deps())
    const correctives = creates().slice(1)
    expect(correctives.map((c) => [c.body!.serie, c.body!.numero, c.key, c.body!.importe_total, c.body!.rectificativa])).toEqual([
      ['R', '2026-000001', 'antwork-re_1-10-12-2026', '-6.05', { codigo: 'R1', tipo: 'I' }],
      ['R', '2026-000002', 'antwork-re_2-10-12-2026', '-6.05', { codigo: 'R1', tipo: 'I' }],
    ])
    expect(correctives[0].body!.rectificadas_sustituidas).toEqual([{ serie: 'F', numero: '2026-000001', fecha_expedicion: '10-12-2026' }])
    expect(record().refunded).toBe(1210)
    expect(email).toHaveBeenCalledTimes(3)
    expect(record().outcome).toBe('done')
  })

  it('corrects a refunded simplified invoice with an R5 in series RS', async () => {
    buyer = { customer_name: null, customer_email: 'a@example.com', customer_tax_ids: [] }
    refunds = [{ id: 're_1', status: 'succeeded', amount: 1210, created: CREATED }]
    await syncChargeInvoices(stripe, 'ch_1', deps())
    expect(creates()[1].body).toMatchObject({ serie: 'RS', simplificada: true, rectificativa: { codigo: 'R5', tipo: 'I' }, importe_total: '-12.10' })
  })

  it('waits for the invoice to be accepted before correcting it', async () => {
    const pending = { ...provider, create: jest.fn(async () => ({ uuid: 'p1', tbai: null, url: null, qr: null, state: 'pending' as const })) }
    states.set('p1', 'Pendiente')
    refunds = [{ id: 're_1', status: 'succeeded', amount: 1210, created: CREATED }]
    await syncChargeInvoices(stripe, 'ch_1', { ...deps(), provider: pending })
    expect(pending.create).toHaveBeenCalledTimes(1)
    expect(record().correctives).toEqual({})
  })

  describe("from Stripe's webhook, which does not wait for Batuz", () => {
    // The real settle wait stays on: a run that slept through it would time out below.
    const webhook = () => ({ ...deps(), settleMs: 60_000, awaitAnswer: false })

    it('sends the invoice and leaves the answer to the reconcile, which reads it without waiting', async () => {
      listed = []
      expect(await syncChargeInvoices(stripe, 'ch_1', webhook())).toEqual({ outcome: 'waiting', sent: 1 })
      expect(calls.map((c) => c.op)).toEqual(['create'])
      expect(record()).toMatchObject({ outcome: 'waiting', invoice: { status: 'pending', providerId: 'u1' } })

      await reconcileTicketbaiInvoices(stripe, { ...deps(), settleMs: 60_000 })
      expect(record()).toMatchObject({ outcome: 'done', invoice: { status: 'accepted' } })
      expect(creates()).toHaveLength(1)
    })

    it('sends nothing twice when Stripe delivers the event again', async () => {
      await syncChargeInvoices(stripe, 'ch_1', webhook())
      expect(await syncChargeInvoices(stripe, 'ch_1', webhook())).toEqual({ outcome: 'done', sent: 0 })
      expect(creates()).toHaveLength(1)
    })

    it('corrects a refund of an invoice sent earlier and still pending here', async () => {
      await syncChargeInvoices(stripe, 'ch_1', webhook())
      refunds = [{ id: 're_1', status: 'succeeded', amount: 1210, created: CREATED + 10 }]
      expect(await syncChargeInvoices(stripe, 'ch_1', webhook())).toEqual({ outcome: 'waiting', sent: 1 })
      expect(record()).toMatchObject({ invoice: { status: 'accepted' }, correctives: { re_1: { status: 'pending' } } })
      listed = []
      await reconcileTicketbaiInvoices(stripe, deps())
      expect(record()).toMatchObject({ outcome: 'done', correctives: { re_1: { status: 'accepted' } } })
      expect(creates()).toHaveLength(2)
    })

    it('still throws when Verifacti fails, for Stripe to retry', async () => {
      failNext = new VerifactiError(503, 'down')
      await expect(syncChargeInvoices(stripe, 'ch_1', webhook())).rejects.toThrow('down')
      expect(record().invoice).toMatchObject({ status: 'reserved', lastError: 'down' })
    })
  })

  it('lists a rejected invoice as failed, and sends it again under the same number when an admin asks', async () => {
    const rejecting = { ...provider, status: jest.fn(async () => ({ state: 'rejected' as const, tbai: null, url: null, qr: null, error: 'Registro duplicado.' })) }
    const created = jest.fn(async () => ({ uuid: `x${++n}`, tbai: null, url: null, qr: null, state: 'pending' as const }))
    await syncChargeInvoices(stripe, 'ch_1', { ...deps(), provider: { ...rejecting, create: created } })
    expect(record()).toMatchObject({ outcome: 'failed', invoice: { status: 'rejected', error: 'Registro duplicado.' } })
    expect(email).not.toHaveBeenCalled()
    await syncChargeInvoices(stripe, 'ch_1', deps(), { resendRejected: true })
    expect(creates().at(-1)).toMatchObject({ key: 'antwork-ch_1-10-12-2026-r1', body: { numero: '2026-000001' } })
    expect(record().invoice).toMatchObject({ status: 'accepted', resends: 1 })
  })

  it('cancels an invoice issued in error, never one with correctives', async () => {
    await syncChargeInvoices(stripe, 'ch_1', deps())
    expect(await cancelChargeInvoice('ch_1', deps())).toEqual({ cancelled: true })
    expect(calls.find((c) => c.op === 'cancel')).toMatchObject({ key: 'antwork-cancel-ch_1', body: { series: 'F', number: '2026-000001', issueDate: '10-12-2026' } })
    expect(record().invoice).toMatchObject({ status: 'cancelled', cancellation: { status: 'cancelled' } })

    db.docs.clear()
    refunds = [{ id: 're_1', status: 'succeeded', amount: 1210, created: CREATED }]
    await syncChargeInvoices(stripe, 'ch_1', deps())
    expect(await cancelChargeInvoice('ch_1', deps())).toEqual({ cancelled: false, reason: 'has_correctives' })
  })

  it('lists the customer’s accepted documents by the Stripe invoice they belong to', async () => {
    refunds = [{ id: 're_1', status: 'succeeded', amount: 1210, created: CREATED }]
    await syncChargeInvoices(stripe, 'ch_1', deps())
    const docs = await taxDocumentsForCustomer('cus_1')
    expect(docs.get('in_1')).toEqual([
      { chargeId: 'ch_1', doc: 'invoice', label: 'F 2026-000001', corrective: false, total: 12.1 },
      { chargeId: 'ch_1', doc: 're_1', label: 'R 2026-000001', corrective: true, total: -12.1 },
    ])
    expect((await taxDocumentsForCustomer('cus_other')).size).toBe(0)
  })

  it('reconciles: polls what waits, invoices a paid charge without a record, and logs what is stale', async () => {
    const pending = { ...provider, create: jest.fn(async () => ({ uuid: 'p1', tbai: null, url: null, qr: null, state: 'pending' as const })), status: jest.fn(async () => ({ state: 'pending' as const, tbai: null, url: null, qr: null, error: null })) }
    await syncChargeInvoices(stripe, 'ch_1', { ...deps(), provider: pending })
    now = new Date('2026-12-12T10:00:00Z')
    const result = await reconcileTicketbaiInvoices(stripe, { ...deps(), provider: pending })
    expect(result).toMatchObject({ checked: 1, failed: 0, missing: ['ch_missing'], uninvoiced: [], stale: ['ch_1'] })
    expect(log.warn).toHaveBeenCalledWith('ticketbai invoices need attention', expect.objectContaining({ event: 'ticketbai_invoices_need_attention', missing_count: 1, not_accepted_count: 1 }))
  })

  it('reconciles: reports every older paid charge still without an invoice, and does not invoice it', async () => {
    db.docs.set('users/u1', { email: 'test@polynode.co', stripeCustomerId: 'cus_team' })
    db.docs.set('ticketbai_invoices/ch_done', { chargeId: 'ch_done', outcome: 'done' })
    listed = [
      paid('ch_old', at('2026-11-02T09:00:00Z')),
      paid('ch_done', at('2026-11-01T09:00:00Z')),
      paid('ch_ours', at('2026-10-30T09:00:00Z'), { customer: 'cus_ours' }),
      paid('ch_team', at('2026-10-29T09:00:00Z'), { customer: 'cus_team' }),
      paid('ch_no_invoice', at('2026-10-28T09:00:00Z'), { payment_intent: null }),
      paid('ch_declined', at('2026-10-27T09:00:00Z'), { status: 'failed', paid: false }),
      paid('ch_first', at('2026-10-16T09:00:00Z')),
    ]
    const result = await reconcileTicketbaiInvoices(stripe, deps())
    expect(result).toMatchObject({ missing: [], uninvoiced: ['ch_old', 'ch_first'], stale: [] })
    expect(creates()).toHaveLength(0)
    expect(db.docs.has('ticketbai_invoices/ch_old')).toBe(false)
    // The listing starts on the configured day, not a few days back.
    expect((stripe.charges.list as jest.Mock).mock.calls.at(-1)![0].created.gte).toBe(at('2026-10-16T00:00:00Z'))
    expect(log.warn).toHaveBeenCalledWith('ticketbai invoices need attention', expect.objectContaining({ uninvoiced_charge_ids: ['ch_old', 'ch_first'], uninvoiced_count: 2, missing_count: 0 }))

    // Night after night, until they are invoiced.
    expect((await reconcileTicketbaiInvoices(stripe, deps())).uninvoiced).toEqual(['ch_old', 'ch_first'])
  })

  it('reconciles from TICKETBAI_RECONCILE_SINCE when it names a day', () => {
    const env = (value?: string) => ({ TICKETBAI_RECONCILE_SINCE: value }) as unknown as NodeJS.ProcessEnv
    expect(reconcileSince(env()).toISOString()).toBe('2026-10-16T00:00:00.000Z')
    expect(reconcileSince(env(' 2027-01-01 ')).toISOString()).toBe('2027-01-01T00:00:00.000Z')
    expect(reconcileSince(env('last month')).toISOString()).toBe('2026-10-16T00:00:00.000Z')
    expect(reconcileSince(env('2027-13-45')).toISOString()).toBe('2026-10-16T00:00:00.000Z')
  })

  describe("a charge held for another EU country's VAT, invoiced with Spanish VAT", () => {
    const ES_RATE = { id: 'txr_1', percentage: 21, effective_percentage: 21, country: 'ES' }
    const asSpanishVat = (dryRun: boolean, d: Json = deps()) => invoiceHeldChargeAsSpanishVat(stripe, 'ch_1', { dryRun }, d)
    const snapshot = () => JSON.stringify([...db.docs.entries()])

    // A consumer in Germany charged 10.00 + 1.90 of German VAT.
    beforeEach(() => {
      buyer = { customer_name: null, customer_email: 'buyer@example.com', customer_tax_ids: [], customer_address: { line1: null, line2: null, postal_code: '10115', city: 'Berlin', state: null, country: 'DE' } }
      taxes = { ...taxes, amount: 190, tax_rate_details: { tax_rate: 'txr_de' } }
      chargeAmount = 1190
      ;(stripe.taxRates.retrieve as jest.Mock).mockImplementation(async () => ({ id: 'txr_de', percentage: 19, country: 'DE' }))
    })
    afterEach(() => {
      ;(stripe.taxRates.retrieve as jest.Mock).mockImplementation(async () => ES_RATE)
    })

    it('stays held without the option, however often it is run', async () => {
      expect(await syncChargeInvoices(stripe, 'ch_1', deps())).toEqual({ outcome: 'needs_attention', sent: 0 })
      expect(await syncChargeInvoices(stripe, 'ch_1', deps())).toEqual({ outcome: 'needs_attention', sent: 0 })
      expect(record()).toMatchObject({ needsAttention: { reason: 'other_eu_vat' }, invoice: null })
      expect(record().foreignVatAsSpanish).toBeUndefined()
      expect(creates()).toHaveLength(0)
    })

    it('dry run: answers the invoice it would issue, writes nothing and spends no number', async () => {
      await syncChargeInvoices(stripe, 'ch_1', deps())
      const before = snapshot()
      expect(await asSpanishVat(true)).toEqual({
        chargeId: 'ch_1',
        dryRun: true,
        invoice: {
          type: 'simplified',
          series: 'S',
          number: null,
          lines: [{ description: 'Antwork Pro', base: 9.83, tax: 2.07, percentage: 21, total: 11.9 }],
          total: 11.9,
          note: FOREIGN_VAT_AS_SPANISH_NOTE,
          status: null,
          emailSkipped: false,
        },
      })
      expect(snapshot()).toBe(before)
      expect(calls).toEqual([])
      expect([...db.docs.keys()].filter((k) => k.startsWith('ticketbai_counters/'))).toEqual([])
      expect(email).not.toHaveBeenCalled()
    })

    it('issues it for the total charged, and never emails the buyer, with customer documents on', async () => {
      await syncChargeInvoices(stripe, 'ch_1', deps())
      const result = await asSpanishVat(false)
      expect(result).toMatchObject({ chargeId: 'ch_1', dryRun: false, outcome: 'done', sent: 1, invoice: { series: 'S', number: '2026-000001', total: 11.9, status: 'accepted', emailSkipped: true } })
      expect(creates()).toHaveLength(1)
      expect(creates()[0]).toMatchObject({
        key: 'antwork-ch_1-10-12-2026',
        body: {
          serie: 'S',
          numero: '2026-000001',
          simplificada: true,
          fecha_operacion: '01-12-2026',
          lineas: [{ importe_unitario: '9.83', importe_total: '11.90' }],
          desglose_iva: [{ base_imponible: '9.83', tipo_impositivo: '21', cuota_impuesto: '2.07' }],
          importe_total: '11.90',
        },
      })
      expect(creates()[0].body).not.toHaveProperty('no_sujeta')
      expect(record()).toMatchObject({
        outcome: 'done',
        needsAttention: null,
        foreignVatAsSpanish: true,
        invoice: { status: 'accepted', total: 11.9, note: FOREIGN_VAT_AS_SPANISH_NOTE, emailSkipped: true, emailedAt: null, emailClaimedAt: null, emailError: null },
      })
      // `deps()` has customer documents on and an email sender: nothing was sent.
      expect(email).not.toHaveBeenCalled()
    })

    it('issues nothing twice and spends no number twice', async () => {
      await syncChargeInvoices(stripe, 'ch_1', deps())
      await asSpanishVat(false)
      const again = await asSpanishVat(false)
      expect(again).toMatchObject({ outcome: 'done', sent: 0, invoice: { number: '2026-000001' } })
      expect(await asSpanishVat(true)).toMatchObject({ dryRun: true, invoice: { number: '2026-000001', status: 'accepted', emailSkipped: true } })
      expect(creates()).toHaveLength(1)
      expect(db.docs.get('ticketbai_counters/S-2026')).toMatchObject({ next: 2 })
      expect(email).not.toHaveBeenCalled()
    })

    it('keeps the number of a failed call, and the retry of any later run is still not emailed', async () => {
      await syncChargeInvoices(stripe, 'ch_1', deps())
      failNext = new VerifactiError(503, 'down')
      await expect(asSpanishVat(false)).rejects.toThrow('down')
      expect(record()).toMatchObject({ foreignVatAsSpanish: true, invoice: { status: 'reserved', number: '2026-000001', lastError: 'down' } })
      // The reconcile's own run, with no option: the same invoice under the same number and key.
      expect(await syncChargeInvoices(stripe, 'ch_1', deps())).toEqual({ outcome: 'done', sent: 1 })
      expect(creates().map((c) => [c.body!.numero, c.key, c.body!.importe_total])).toEqual([
        ['2026-000001', 'antwork-ch_1-10-12-2026', '11.90'],
        ['2026-000001', 'antwork-ch_1-10-12-2026', '11.90'],
      ])
      expect(record().invoice).toMatchObject({ status: 'accepted', emailSkipped: true })
      expect(email).not.toHaveBeenCalled()
    })

    it('emails nothing when Batuz answers later by webhook, nor for a refund’s corrective, and shows the buyer no document', async () => {
      await syncChargeInvoices(stripe, 'ch_1', deps())
      states.set('p1', 'Pendiente')
      const pending = { ...provider, create: jest.fn(async () => ({ uuid: 'p1', tbai: null, url: null, qr: null, state: 'pending' as const })) }
      expect(await asSpanishVat(false, { ...deps(), provider: pending })).toMatchObject({ outcome: 'waiting', invoice: { status: 'pending', emailSkipped: false } })
      await applyProviderStatuses(stripe, [{ uuid: 'p1', state: 'accepted', tbai: 'TBAI-x', url: null, error: null }], deps())
      expect(record()).toMatchObject({ outcome: 'done', invoice: { status: 'accepted', emailSkipped: true, emailedAt: null } })

      refunds = [{ id: 're_1', status: 'succeeded', amount: 1190, created: CREATED + 10 }]
      expect(await syncChargeInvoices(stripe, 'ch_1', deps())).toEqual({ outcome: 'done', sent: 1 })
      expect(creates().at(-1)!.body).toMatchObject({ serie: 'RS', rectificativa: { codigo: 'R5', tipo: 'I' }, importe_total: '-11.90' })
      expect(record().correctives.re_1).toMatchObject({ status: 'accepted', emailSkipped: true, emailedAt: null })
      expect(email).not.toHaveBeenCalled()
      expect((await taxDocumentsForCustomer('cus_1')).size).toBe(0)
      expect(await customerTaxDocument('cus_1', 'ch_1', 'invoice')).toBeNull()
    })

    it('refuses a charge that is not on the admin list, or not held for that reason, and writes nothing', async () => {
      expect(await asSpanishVat(false)).toMatchObject({ refused: 'not_on_admin_list' })
      expect(db.docs.size).toBe(0)

      // Held for another reason: a buyer in Spain charged no VAT.
      buyer = { customer_name: null, customer_email: 'a@example.com', customer_tax_ids: [] }
      taxes = { ...taxes, amount: 0, taxability_reason: 'not_collecting' }
      ;(stripe.taxRates.retrieve as jest.Mock).mockImplementation(async () => ({ ...ES_RATE, percentage: 0, effective_percentage: 0 }))
      await syncChargeInvoices(stripe, 'ch_1', deps())
      expect(record().needsAttention).toMatchObject({ reason: 'spanish_sale_without_tax' })
      let before = snapshot()
      for (const dryRun of [true, false]) expect(await asSpanishVat(dryRun)).toMatchObject({ refused: 'not_other_eu_vat', detail: 'The charge is held as spanish_sale_without_tax' })
      expect(snapshot()).toBe(before)

      // Invoiced already, with Spanish VAT of its own.
      db.docs.clear()
      taxes = { ...taxes, amount: 210, taxability_reason: 'standard_rated' }
      chargeAmount = 1210
      ;(stripe.taxRates.retrieve as jest.Mock).mockImplementation(async () => ES_RATE)
      await syncChargeInvoices(stripe, 'ch_1', deps(), { foreignEuVatAsSpanish: true })
      expect(record().foreignVatAsSpanish).toBeUndefined()
      expect(email).toHaveBeenCalledTimes(1)
      before = snapshot()
      for (const dryRun of [true, false]) expect(await asSpanishVat(dryRun)).toMatchObject({ refused: 'not_other_eu_vat', detail: 'The charge is invoiced already' })
      expect(snapshot()).toBe(before)
      expect(creates()).toHaveLength(1)
    })

    it('refuses a charge Stripe no longer shows as taxed by another EU country, though the record still says so', async () => {
      await syncChargeInvoices(stripe, 'ch_1', deps())
      taxes = { ...taxes, amount: 210 }
      chargeAmount = 1210
      ;(stripe.taxRates.retrieve as jest.Mock).mockImplementation(async () => ES_RATE)
      const before = snapshot()
      expect(await asSpanishVat(false)).toMatchObject({ refused: 'not_other_eu_vat' })
      expect(snapshot()).toBe(before)
      expect(creates()).toHaveLength(0)
    })

    it('says so where invoicing is off', async () => {
      expect(await invoiceHeldChargeAsSpanishVat(stripe, 'ch_1', { dryRun: false }, { now: () => now })).toEqual({ error: 'not_configured' })
    })
  })

  describe('the backfill', () => {
    const FROM = new Date('2026-10-16T00:00:00Z')
    const run = async (options: { dryRun: boolean; limit?: number }, d: Json = deps()) => {
      const result = await backfillTicketbaiInvoices(stripe, { from: FROM, ...options }, d)
      if ('error' in result) throw new Error(result.error)
      return result as BackfillResult
    }
    const byId = (result: BackfillResult) => Object.fromEntries(result.rows.map((r) => [r.chargeId, r]))

    beforeEach(() => {
      db.docs.set('users/u1', { email: 'test@polynode.co', stripeCustomerId: 'cus_team' })
      db.docs.set('ticketbai_invoices/ch_done', { chargeId: 'ch_done', outcome: 'done', invoice: { status: 'accepted' } })
      db.docs.set('ticketbai_invoices/ch_listed', { chargeId: 'ch_listed', outcome: 'needs_attention', invoice: null })
      listed = [
        paid('ch_new', at('2026-12-05T09:00:00Z')),
        paid('ch_done', at('2026-12-04T09:00:00Z')),
        paid('ch_listed', at('2026-12-03T09:00:00Z')),
        paid('ch_billing', at('2026-11-20T09:00:00Z'), { billing_details: { email: 'Someone@Polynode.co' } }),
        paid('ch_ours', at('2026-11-10T09:00:00Z'), { customer: { id: 'cus_ours', email: 'someone@polynode.co' } }),
        paid('ch_team', at('2026-11-05T09:00:00Z'), { customer: 'cus_team' }),
        paid('ch_no_invoice', at('2026-11-01T09:00:00Z'), { payment_intent: null }),
        paid('ch_declined', at('2026-10-27T09:00:00Z'), { status: 'failed', paid: false }),
        paid('ch_old', at('2026-10-16T09:00:00Z')),
      ]
    })

    it('dry run: says what it would do with each charge, oldest first, and changes nothing', async () => {
      const before = JSON.stringify([...db.docs.entries()])
      const result = await run({ dryRun: true })
      expect(result.rows.map((r) => r.chargeId)).toEqual(['ch_old', 'ch_no_invoice', 'ch_team', 'ch_ours', 'ch_billing', 'ch_listed', 'ch_done', 'ch_new'])
      expect(byId(result)).toMatchObject({
        ch_old: { created: '2026-10-16T09:00:00.000Z', amount: 1210, currency: 'eur', action: 'invoice', invoiceType: 'full', eur: 12.1 },
        ch_new: { action: 'invoice', eur: 12.1 },
        ch_done: { action: 'skip', reason: 'already_invoiced' },
        ch_listed: { action: 'skip', reason: 'on_admin_list' },
        ch_billing: { action: 'skip', reason: 'internal_account' },
        ch_ours: { action: 'skip', reason: 'internal_account' },
        ch_team: { action: 'skip', reason: 'internal_account' },
        ch_no_invoice: { action: 'skip', reason: 'no_stripe_invoice' },
      })
      expect(result.summary).toEqual({ charges: 8, toInvoice: 2, needsAttention: 0, internal: 3, alreadyInvoiced: 1, onAdminList: 1, noStripeInvoice: 1, eurTotal: 24.2, invoiced: 0, failed: 0, remaining: 0 })
      expect(calls).toEqual([])
      expect(JSON.stringify([...db.docs.entries()])).toBe(before)
      expect((stripe.charges.list as jest.Mock).mock.calls.at(-1)![0]).toMatchObject({ created: { gte: at('2026-10-16T00:00:00Z'), lte: at('2026-12-10T09:00:00Z') } })
    })

    it('dry run: names the charge the code will not invoice alone, and works with invoicing off', async () => {
      taxes = { ...taxes, tax_rate_details: { tax_rate: 'txr_de' } }
      ;(stripe.taxRates.retrieve as jest.Mock).mockResolvedValueOnce({ id: 'txr_de', percentage: 19, country: 'DE' })
      const result = await run({ dryRun: true }, { now: () => now })
      expect(byId(result).ch_old).toMatchObject({ action: 'needs_attention', reason: 'other_eu_vat' })
      expect(result.summary).toMatchObject({ toInvoice: 1, needsAttention: 1, eurTotal: 12.1 })
    })

    it('invoices through the webhook’s own path: issued today, the charge’s day as operation date, never emailed', async () => {
      ;(stripe.charges.retrieve as jest.Mock).mockImplementation(async (id: string) => listed.find((c) => c.id === id))
      const result = await run({ dryRun: false })
      expect(creates().map((c) => [c.key, c.body!.numero, c.body!.fecha_expedicion, c.body!.fecha_operacion])).toEqual([
        ['antwork-ch_old-10-12-2026', '2026-000001', '10-12-2026', '16-10-2026'],
        ['antwork-ch_new-10-12-2026', '2026-000002', '10-12-2026', '05-12-2026'],
      ])
      expect(byId(result)).toMatchObject({ ch_old: { action: 'invoice', outcome: 'done' }, ch_new: { action: 'invoice', outcome: 'done' }, ch_team: { action: 'skip', reason: 'internal_account' } })
      expect(result.summary).toMatchObject({ invoiced: 2, failed: 0, remaining: 0 })
      // `deps()` has customer documents on: the backfill still emails nobody.
      expect(email).not.toHaveBeenCalled()
      expect(db.docs.get('ticketbai_invoices/ch_old')).toMatchObject({ outcome: 'done', invoice: { status: 'accepted', emailSkipped: true, emailedAt: null } })
      for (const id of ['ch_team', 'ch_ours', 'ch_billing', 'ch_no_invoice']) expect(db.docs.has(`ticketbai_invoices/${id}`)).toBe(false)

      // Run again: every charge is skipped, nothing is sent twice.
      const again = await run({ dryRun: false })
      expect(creates()).toHaveLength(2)
      expect(again.summary).toMatchObject({ toInvoice: 0, alreadyInvoiced: 3, invoiced: 0 })
    })

    it('sends at most `limit` charges a run and says how many are left', async () => {
      const first = await run({ dryRun: false, limit: 1 })
      expect(creates().map((c) => c.key)).toEqual(['antwork-ch_old-10-12-2026'])
      expect(byId(first).ch_new).toMatchObject({ action: 'invoice', deferred: true })
      expect(first.summary).toMatchObject({ invoiced: 1, remaining: 1 })
      const second = await run({ dryRun: false, limit: 1 })
      expect(creates().map((c) => c.key)).toEqual(['antwork-ch_old-10-12-2026', 'antwork-ch_new-10-12-2026'])
      expect(second.summary).toMatchObject({ invoiced: 1, remaining: 0, alreadyInvoiced: 2 })
    })

    it('stops after three failures in a row, and leaves the rest for the next run', async () => {
      listed = ['a', 'b', 'c', 'd', 'e'].map((id, i) => paid(`ch_${id}`, at('2026-11-01T09:00:00Z') + i)).reverse()
      const down = { ...provider, create: jest.fn(async () => { throw new VerifactiError(503, 'down') }) }
      const result = await run({ dryRun: false }, { ...deps(), provider: down })
      expect(down.create).toHaveBeenCalledTimes(3)
      expect(result.stopped).toBe('consecutive_failures')
      expect(result.rows.map((r) => r.error ?? (r.deferred ? 'deferred' : r.outcome))).toEqual(['down', 'down', 'down', 'deferred', 'deferred'])
      expect(result.summary).toMatchObject({ invoiced: 0, failed: 3, remaining: 2 })
      // A failed send keeps its number on the admin list; the backfill does not send it again.
      expect((await run({ dryRun: true })).rows.map((r) => r.reason ?? r.action)).toEqual(['on_admin_list', 'on_admin_list', 'on_admin_list', 'invoice', 'invoice'])
    })

    it('refuses to run where invoicing is off', async () => {
      expect(await backfillTicketbaiInvoices(stripe, { from: FROM, dryRun: false }, { now: () => now })).toEqual({ error: 'not_configured' })
      expect(db.docs.has('ticketbai_invoices/ch_old')).toBe(false)
    })

    it('does not take a charge for a customer’s when the lookup fails', async () => {
      ;(stripe.customers.retrieve as jest.Mock).mockRejectedValueOnce(new Error('stripe is down'))
      listed = [paid('ch_team', at('2026-11-05T09:00:00Z'), { customer: 'cus_team' })]
      const result = await run({ dryRun: false })
      expect(result.rows[0]).toMatchObject({ error: 'stripe is down' })
      expect(creates()).toHaveLength(0)
    })
  })
})

describe('the customer documents', () => {
  const doc = {
    series: 'F', number: '2026-000001', issueDate: '10-12-2026', operationDate: '01-12-2026', type: 'full' as const,
    lines: [{ description: '1 × Pro', base: 10, percentage: 0, notSubject: true }], total: 10, note: 'Original charge: 11.00 USD.',
    corrects: null, status: 'accepted' as const, attempts: 1, resends: 0, providerId: 'u1', tbai: 'TBAI-B75994186-101226-abc-051',
    url: 'https://batuz.eus/QRTBAI/?id=TBAI-B75994186-101226-abc-051&s=F&nf=2026-000001&i=10.00&cr=051', qr: QR,
    error: null, lastError: null, sentAt: null, statusAt: null, emailedAt: null, emailClaimedAt: null, emailError: null,
  }
  const buyer = { name: 'Tech Ltd 株式会社', email: 'x@example.com', address: { line1: '1 Main St', line2: null, postalCode: 'D01', city: 'Dublin', state: null, country: 'IE' }, id: { kind: 'eu_vat' as const, number: 'IE6388047V', country: 'IE' } }

  it('renders the PDF in both languages, with the QR, and survives characters the font lacks', async () => {
    for (const locale of ['en', 'es'] as const) {
      const pdf = await renderInvoicePdf({ buyer }, doc, locale)
      expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-')
      expect(pdf.length).toBeGreaterThan(1500)
    }
  })

  it('writes the email in the buyer’s language', () => {
    expect(renderTaxDocumentEmail(doc, 'es').subject).toBe('Tu factura de Antwork F 2026-000001')
    expect(renderTaxDocumentEmail({ ...doc, corrects: { code: 'R1', series: 'F', number: '1', issueDate: 'x' } }, 'en').subject).toBe('Your Antwork corrective invoice F 2026-000001')
  })
})
