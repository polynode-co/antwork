import { FieldValue } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { paidPlanOf } from '@/lib/billing/entitlements'
import { PARTNER_EARNINGS, entryStatus, summarizeEntries, type CurrencyTotals, type PartnerEntry } from './ledger'

/**
 * What a partner sees, what an admin pays, and the record that it was paid
 * (#3401). Payouts are made by hand, outside the app, monthly; `markPartnerPaid`
 * only records one (date, amount, reference) and marks the entries it covered.
 */

export const PARTNER_PAYOUTS = 'partner_payouts'

export interface PartnerDashboard {
  slug: string
  clicks: number
  signups: number
  payingCustomers: number
  totals: CurrencyTotals[]
}

/** The partner page's figures. Counts only: no customer is named. Null for an account that is no partner. */
export async function partnerDashboard(uid: string, nowMs = Date.now()): Promise<PartnerDashboard | null> {
  const db = getAdminDb()
  const user = (await db.collection('users').doc(uid).get()).data()
  const slug = (user?.partner as { slug?: unknown } | undefined)?.slug
  if (typeof slug !== 'string') return null
  const partner = (await db.collection('partners').doc(slug).get()).data()
  if (!partner || partner.uid !== uid) return null

  const [referred, entries] = await Promise.all([
    db.collection('users').where('partnerReferral.partnerUid', '==', uid).get(),
    db.collection(PARTNER_EARNINGS).where('partnerUid', '==', uid).get(),
  ])
  return {
    slug,
    clicks: typeof partner.clicks === 'number' ? partner.clicks : 0,
    signups: referred.size,
    payingCustomers: referred.docs.filter((d) => paidPlanOf(d.data()) !== null).length,
    totals: summarizeEntries(entries.docs.map((d) => d.data() as PartnerEntry), nowMs),
  }
}

export interface PayableRow {
  slug: string
  partnerUid: string
  email: string
  currency: string
  /** Minor units; negative when reversals exceed what is payable. */
  payable: number
  entries: number
}

/** Every partner's payable balance, per currency (non-zero only), for the payout report. */
export async function payableBalances(nowMs = Date.now()): Promise<PayableRow[]> {
  const db = getAdminDb()
  const partners = await db.collection('partners').get()
  const rows: PayableRow[] = []
  for (const doc of partners.docs) {
    const uid = doc.get('uid')
    if (typeof uid !== 'string') continue
    const [user, entries] = await Promise.all([
      db.collection('users').doc(uid).get(),
      db.collection(PARTNER_EARNINGS).where('partnerUid', '==', uid).get(),
    ])
    const byCurrency = new Map<string, { payable: number; entries: number }>()
    for (const entryDoc of entries.docs) {
      const entry = entryDoc.data() as PartnerEntry
      if (entryStatus(entry, nowMs) !== 'payable') continue
      const row = byCurrency.get(entry.currency) ?? { payable: 0, entries: 0 }
      row.payable += entry.amount
      row.entries += 1
      byCurrency.set(entry.currency, row)
    }
    for (const [currency, row] of byCurrency) {
      if (row.payable === 0) continue
      rows.push({ slug: doc.id, partnerUid: uid, email: String(user.data()?.email ?? ''), currency, ...row })
    }
  }
  return rows.sort((a, b) => a.slug.localeCompare(b.slug) || a.currency.localeCompare(b.currency))
}

/** One CSV field: quoted when it must be, and never read as a formula by a spreadsheet. */
function csvField(value: string | number): string {
  let s = String(value)
  // A number (`-7.25` included) is data; any other text opening like a formula is quoted.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function payableCsv(rows: PayableRow[]): string {
  const header = ['partner_slug', 'partner_uid', 'email', 'currency', 'payable_minor', 'payable', 'entries']
  const lines = rows.map((r) =>
    [r.slug, r.partnerUid, r.email, r.currency, r.payable, (r.payable / 100).toFixed(2), r.entries].map(csvField).join(',')
  )
  return [header.join(','), ...lines].join('\n') + '\n'
}

export type MarkPaidResult =
  | { ok: true; payoutId: string; amount: number; entries: number }
  | { ok: false; reason: 'no_partner' | 'nothing_payable' }
  | { ok: false; reason: 'amount_mismatch'; payable: number }

/**
 * Record a payout made outside the app: every entry of that partner and
 * currency payable right now is marked with it. The amount must be exactly
 * what is payable, so the books and the transfer always agree; read it from the
 * payout report first.
 */
export async function markPartnerPaid(input: {
  slug: string
  currency: string
  amount: number
  reference: string
  paidOn: string
  nowMs?: number
}): Promise<MarkPaidResult> {
  const nowMs = input.nowMs ?? Date.now()
  const db = getAdminDb()
  const partnerRef = db.collection('partners').doc(input.slug)
  const payoutRef = db.collection(PARTNER_PAYOUTS).doc()
  return db.runTransaction(async (tx) => {
    const partner = await tx.get(partnerRef)
    const uid = partner.get('uid')
    if (!partner.exists || typeof uid !== 'string') return { ok: false as const, reason: 'no_partner' as const }
    const entries = await tx.get(db.collection(PARTNER_EARNINGS).where('partnerUid', '==', uid))
    const due = entries.docs.filter((d) => {
      const entry = d.data() as PartnerEntry
      return entry.currency === input.currency && entryStatus(entry, nowMs) === 'payable'
    })
    const payable = due.reduce((sum, d) => sum + (d.data() as PartnerEntry).amount, 0)
    if (payable <= 0) return { ok: false as const, reason: 'nothing_payable' as const }
    if (payable !== input.amount) return { ok: false as const, reason: 'amount_mismatch' as const, payable }
    tx.set(payoutRef, {
      partnerUid: uid,
      slug: input.slug,
      currency: input.currency,
      amount: payable,
      reference: input.reference,
      paidOn: input.paidOn,
      entryIds: due.map((d) => d.id),
      recordedAt: FieldValue.serverTimestamp(),
    })
    for (const d of due) tx.update(d.ref, { payoutId: payoutRef.id })
    return { ok: true as const, payoutId: payoutRef.id, amount: payable, entries: due.length }
  })
}
