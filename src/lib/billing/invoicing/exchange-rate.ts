import type Stripe from 'stripe';

/**
 * The euro value of a Stripe charge, for its TicketBAI invoice (`ticketbai-invoicing.ts`).
 *
 * A Spanish invoice states its amounts in euros, whatever currency the buyer
 * paid in. This file is the one place that decides which exchange rate turns a
 * charge into euros, so the rate source can change without touching the
 * invoice code: `eurRateForCharge` is the whole contract.
 *
 * The rate used now, in order:
 *
 * 1. A charge in EUR: no conversion (rate 1).
 * 2. A charge Stripe settled in EUR: Stripe's own conversion, the
 *    `exchange_rate` of the charge's balance transaction. That is the rate the
 *    money actually arrived at.
 * 3. A charge Stripe settled in another currency (USD, once USD is a settlement
 *    currency): Stripe's rate from the charge currency to the settlement
 *    currency (1 when they are the same), times the European Central Bank's
 *    euro reference rate for that settlement currency on the day of the charge
 *    (the latest published on or before it).
 *
 * A rate that cannot be found throws: the invoice is retried later rather than
 * issued at a guessed rate.
 */

export type RateSource = 'none' | 'stripe' | 'stripe+ecb' | 'ecb';

export interface EurRate {
  /** Euros per one major unit of the charge currency. */
  rate: number;
  source: RateSource;
  /** The day the rate applies to (YYYY-MM-DD, UTC). */
  date: string;
}

/** Currencies Stripe counts without minor units, and the ones it counts in thousandths. */
const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);
const THREE_DECIMAL = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd']);

/** How many minor units make one major unit of a Stripe currency. */
export function minorUnitsPerMajor(currency: string): number {
  const code = currency.toLowerCase();
  if (ZERO_DECIMAL.has(code)) return 1;
  if (THREE_DECIMAL.has(code)) return 1000;
  return 100;
}

/** A Stripe amount (minor units of `currency`) in euros at `rate`, rounded to the cent. */
export function toEur(minor: number, currency: string, rate: number): number {
  return Math.round((minor / minorUnitsPerMajor(currency)) * rate * 100) / 100;
}

/** "22.99 USD": a Stripe amount as the buyer saw it. */
export function formatOriginal(minor: number, currency: string): string {
  const per = minorUnitsPerMajor(currency);
  const decimals = per === 1 ? 0 : per === 1000 ? 3 : 2;
  return `${(minor / per).toFixed(decimals)} ${currency.toUpperCase()}`;
}

const dayOf = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

export async function eurRateForCharge(
  charge: Pick<Stripe.Charge, 'currency' | 'created' | 'balance_transaction'>,
  stripe: Stripe,
  ecb: EcbRates = defaultEcbRates
): Promise<EurRate> {
  const date = dayOf(charge.created);
  if (charge.currency.toLowerCase() === 'eur') return { rate: 1, source: 'none', date };

  const btRef = charge.balance_transaction;
  if (!btRef) throw new Error('Charge has no balance transaction yet');
  const bt = typeof btRef === 'string' ? await stripe.balanceTransactions.retrieve(btRef) : btRef;
  // `exchange_rate`: amount in the charge currency × rate = amount in the
  // settlement currency; null when no conversion happened.
  const toSettlement = bt.exchange_rate ?? 1;
  const settlement = bt.currency.toLowerCase();
  if (settlement === 'eur') return { rate: toSettlement, source: 'stripe', date };

  const eurPerSettlement = await ecb.eurPer(settlement, date);
  return {
    rate: Math.round(toSettlement * eurPerSettlement * 1e8) / 1e8,
    source: bt.exchange_rate ? 'stripe+ecb' : 'ecb',
    date,
  };
}

export interface EcbRates {
  /** Euros per one unit of `currency` on `date` (the latest ECB rate on or before it). */
  eurPer(currency: string, date: string): Promise<number>;
}

/** The ECB's last 90 days of euro reference rates (published each working day around 16:00 CET). */
const ECB_90D = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml';
const ECB_TTL_MS = 6 * 60 * 60 * 1000;

/** `{ date: { USD: 1.0801, … } }` from the ECB's XML: units of each currency per euro. */
export function parseEcbXml(xml: string): Map<string, Map<string, number>> {
  const days = new Map<string, Map<string, number>>();
  const dayRe = /<Cube time=['"](\d{4}-\d{2}-\d{2})['"]>([\s\S]*?)<\/Cube>/g;
  const rateRe = /<Cube currency=['"]([A-Z]{3})['"] rate=['"]([\d.]+)['"]\s*\/>/g;
  for (const [, date, body] of xml.matchAll(dayRe)) {
    const rates = new Map<string, number>();
    for (const [, code, rate] of body.matchAll(rateRe)) rates.set(code, Number(rate));
    days.set(date, rates);
  }
  return days;
}

/** The rate for `currency` on the latest day at or before `date` that has one. */
export function ecbEurPer(days: Map<string, Map<string, number>>, currency: string, date: string): number | null {
  const code = currency.toUpperCase();
  const candidates = [...days.keys()].filter((d) => d <= date).sort().reverse();
  for (const day of candidates) {
    const perEur = days.get(day)?.get(code);
    if (perEur && perEur > 0) return 1 / perEur;
  }
  return null;
}

let ecbCache: { at: number; days: Map<string, Map<string, number>> } | null = null;

const defaultEcbRates: EcbRates = {
  async eurPer(currency, date) {
    if (!ecbCache || Date.now() - ecbCache.at > ECB_TTL_MS) {
      const res = await fetch(ECB_90D, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`ECB reference rates answered ${res.status}`);
      ecbCache = { at: Date.now(), days: parseEcbXml(await res.text()) };
    }
    const rate = ecbEurPer(ecbCache.days, currency, date);
    if (rate === null) throw new Error(`No ECB reference rate for ${currency.toUpperCase()} on or before ${date}`);
    return rate;
  },
};
