import { formatOriginal, toEur, type EurRate } from './exchange-rate';

/**
 * The invoice for one paid Stripe charge, and the corrective for one of its
 * refunds, decided without any provider in sight. Pure: the Stripe objects are
 * read into `ChargeFacts` first (`ticketbai-invoicing.ts`), so every fiscal
 * decision here can be tested alone, and the provider connector
 * (`verifacti.ts`) only maps the plan to its own body.
 *
 * Every amount is in euros at the charge's rate (`exchange-rate.ts`); a note
 * keeps the amount and currency actually charged. The gross is converted
 * once and base and VAT derived from it, so the invoice total is the charge
 * in euros to the cent (`eurLines`). The tax treatment follows
 * what Stripe Tax decided for each line:
 *
 * | Stripe charged                          | Line                                      |
 * |-----------------------------------------|-------------------------------------------|
 * | Spanish VAT                             | IVA at that rate                          |
 * | No tax, reverse charge (EU business)    | not subject by place of supply (RL)       |
 * | No tax, buyer outside the EU            | not subject by place of supply (RL)       |
 *
 * A proration credit is a line of its own, with a negative amount and the
 * same tax credited back, and stays one on the invoice. A customer balance
 * Stripe applied is how part of the invoice was paid, not a discount: the
 * invoice is what Stripe invoiced (its lines, tax included), and on a
 * charge not in euros the note names the smaller amount the card paid.
 *
 * Who the invoice names: a buyer with a tax ID gets a full invoice naming them
 * by NIF, EU VAT number or other tax ID. A buyer without one gets a simplified
 * invoice, which TicketBAI also accepts for a sale not subject by place of
 * supply. Anything else (another EU country's VAT, a Spanish sale without
 * VAT, a full invoice without the buyer's name) is not guessed: it comes back
 * as `needs_attention` with the reason, for an admin to settle, and no
 * invoice number is spent on it.
 *
 * One of those an admin can settle here: a charge held for another EU
 * country's VAT is invoiced, with `foreignEuVatAsSpanish`, as a sale with
 * Spanish VAT (the treatment below the EU distance-sales threshold, without
 * the one-stop shop). Each such line keeps its gross, the amount with the
 * other country's tax in it, and that gross is split at `SPANISH_VAT_RATE`,
 * so the invoice total is still what was charged. A note says so.
 */

export interface StripeTaxFact {
  /** Minor units of the charge currency. */
  amount: number;
  /** The base the tax was computed on, minor units; null when Stripe gives none. */
  taxableAmount: number | null;
  percentage: number;
  /** ISO country of the tax rate, upper case; null when Stripe gives none. */
  country: string | null;
  taxabilityReason: string | null;
}

export interface ChargeLineFact {
  description: string;
  quantity: number;
  /** The line after discounts, before exclusive tax, minor units. */
  amount: number;
  /** Discount taken off the line, minor units. */
  discount: number;
  /** Whether `amount` includes the tax (inclusive prices). */
  taxInclusive: boolean;
  taxes: StripeTaxFact[];
}

export interface BuyerAddress {
  line1: string | null;
  line2: string | null;
  postalCode: string | null;
  city: string | null;
  state: string | null;
  /** ISO alpha-2, upper case. */
  country: string | null;
}

export interface BuyerFact {
  name: string | null;
  email: string | null;
  address: BuyerAddress | null;
  /** Stripe tax IDs: `type` as Stripe names it (`eu_vat`, `es_cif`, …), `value` as entered. */
  taxIds: Array<{ type: string; value: string }>;
}

export interface ChargeFacts {
  chargeId: string;
  stripeInvoiceId: string;
  currency: string;
  /** The charge, minor units. */
  amount: number;
  /** When the charge was made (unix seconds): the operation date when the invoice is issued on a later day. */
  created: number;
  rate: EurRate;
  buyer: BuyerFact;
  lines: ChargeLineFact[];
}

/** The buyer's identifier, from the tax IDs Checkout collected. */
export type BuyerId =
  | { kind: 'nif'; nif: string }
  | { kind: 'eu_vat'; number: string; country: string }
  | { kind: 'other'; number: string; country: string };

/** The buyer as the invoice names them. A simplified invoice carries no `id`. */
export interface InvoiceBuyer {
  name: string | null;
  email: string | null;
  address: BuyerAddress | null;
  id: BuyerId | null;
}

/** One line of an issued invoice or corrective, kept on the record so a refund corrects it at the same rate. */
export interface InvoiceLine {
  description: string;
  /** Euros, before tax; negative on a corrective. */
  base: number;
  /** The VAT rate, 0 on a line not subject. */
  percentage: number;
  /** Not subject to Spanish VAT by place of supply (TicketBAI cause RL). */
  notSubject: boolean;
  /**
   * The VAT in euros, fixed when the line was split from its converted gross
   * (`splitGross`), so base + tax is that gross to the cent. Absent on a line
   * stored before it was kept, whose tax `invoiceTotals` derives from the base.
   */
  tax?: number;
}

export type InvoiceType = 'full' | 'simplified';

export type NeedsAttentionReason =
  | 'unsupported_tax'
  | 'other_eu_vat'
  | 'spanish_sale_without_tax'
  | 'unidentified_buyer_reverse_charge'
  | 'mixed_tax_treatment'
  | 'incomplete_recipient'
  | 'simplified_over_limit';

export type InvoicePlan =
  | { kind: 'issue'; type: InvoiceType; buyer: InvoiceBuyer; lines: InvoiceLine[]; note: string | null }
  | { kind: 'needs_attention'; reason: NeedsAttentionReason; detail: string };

/** The EU Member States, by the ISO codes Stripe uses (Greece is GR). */
export const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

/** A simplified invoice above this needs an art. 4.2 activity; a SaaS subscription has none. */
export const SIMPLIFIED_LIMIT_EUR = 400;

/** The Spanish general VAT rate, for a line invoiced with Spanish VAT in place of another EU country's. */
export const SPANISH_VAT_RATE = 21;

export interface PlanOptions {
  /**
   * An admin's decision, never the default: a line Stripe charged another EU
   * country's VAT on becomes a line with Spanish VAT on the same gross, where
   * the plan otherwise holds the charge as `other_eu_vat`.
   */
  foreignEuVatAsSpanish?: boolean;
}

/** The note of an invoice planned with `foreignEuVatAsSpanish`. */
export const FOREIGN_VAT_AS_SPANISH_NOTE = `Charged with the VAT of another EU Member State; invoiced with Spanish VAT (${SPANISH_VAT_RATE}%) on the same total.`;

export const round2 = (n: number) => Math.round(n * 100) / 100;

const VAT_PREFIX_TO_COUNTRY: Record<string, string> = { EL: 'GR' };

export function buyerIdentifier(buyer: BuyerFact): BuyerId | null {
  const clean = (v: string) => v.replace(/[\s.-]/g, '').toUpperCase();
  for (const { type, value } of buyer.taxIds) {
    const v = clean(value);
    if (!v) continue;
    if (type === 'es_cif') return { kind: 'nif', nif: v.replace(/^ES/, '') };
    if (type === 'eu_vat') {
      const prefix = v.slice(0, 2);
      if (prefix === 'ES') return { kind: 'nif', nif: v.slice(2) };
      const country = VAT_PREFIX_TO_COUNTRY[prefix] ?? prefix;
      if (EU_COUNTRIES.has(country)) return { kind: 'eu_vat', number: v, country };
    }
  }
  const other = buyer.taxIds.find((t) => clean(t.value));
  const country = buyer.address?.country ?? null;
  if (other && country && country !== 'ES') return { kind: 'other', number: clean(other.value), country };
  return null;
}

/** "1 × Pro (at $19.00 / month)" → "1 × Pro": the price in the charge currency stays out of a euro invoice. */
export function lineDescription(line: ChargeLineFact): string {
  const base = line.description.replace(/\s*\(at [^)]*\)\s*$/, '').trim() || 'Antwork subscription';
  return line.discount > 0 ? `${base} (discount applied)` : base;
}

interface ClassifiedLine {
  description: string;
  percentage: number;
  notSubject: boolean;
  reverseCharge: boolean;
  /** Charged another EU country's VAT, and invoiced with Spanish VAT on the same gross. */
  foreignVat?: boolean;
}

/** Rounds half away from zero, so a negative amount rounds as its positive does. */
const roundHalfAway = (n: number) => Math.sign(n) * Math.round(Math.abs(n));

/**
 * A gross amount, in cents, split into its base and VAT, both in cents:
 * base = gross / (1 + rate) to the cent, VAT the rest, so base + VAT is the
 * gross exactly. A line not subject is all base.
 */
export function splitGross(grossCents: number, percentage: number, notSubject: boolean): { base: number; tax: number } {
  if (notSubject || percentage === 0) return { base: grossCents, tax: 0 };
  const base = roundHalfAway((grossCents * 100) / (100 + percentage));
  return { base, tax: grossCents - base };
}

/** A line's gross (tax included) in minor units of the charge currency. */
function grossMinor(line: ChargeLineFact): number {
  const taxMinor = line.taxes.reduce((s, t) => s + t.amount, 0);
  return line.taxInclusive ? line.amount : line.amount + taxMinor;
}

function classifyLine(line: ChargeLineFact, facts: ChargeFacts, options: PlanOptions): ClassifiedLine | { reason: NeedsAttentionReason; detail: string } {
  // A credit line (the "Unused time" of a plan change) carries its tax as a
  // negative amount: VAT credited back at the line's rate, not a line without tax.
  const charged = line.taxes.filter((t) => t.amount !== 0);
  const description = lineDescription(line);
  const buyerCountry = facts.buyer.address?.country ?? null;

  if (charged.length > 1) {
    return { reason: 'unsupported_tax', detail: `Several taxes on one line: ${charged.map((t) => `${t.country ?? '?'} ${t.percentage}%`).join(', ')}` };
  }
  if (charged.length === 1) {
    const tax = charged[0];
    const country = tax.country ?? buyerCountry;
    if (country === 'ES') return { description, percentage: tax.percentage, notSubject: false, reverseCharge: false };
    if (country && EU_COUNTRIES.has(country)) {
      if (options.foreignEuVatAsSpanish) return { description, percentage: SPANISH_VAT_RATE, notSubject: false, reverseCharge: false, foreignVat: true };
      // OSS: TicketBAI files it as not subject with foreign VAT (cause IE), a shape not yet proven in the sandbox.
      return { reason: 'other_eu_vat', detail: `VAT of ${country} charged at ${tax.percentage}% (OSS)` };
    }
    return { reason: 'unsupported_tax', detail: `Tax charged for ${country ?? 'an unknown country'} at ${tax.percentage}%` };
  }

  // No tax on the line.
  const reverseCharge = line.taxes.some((t) => t.taxabilityReason === 'reverse_charge');
  if (reverseCharge || (buyerCountry && !EU_COUNTRIES.has(buyerCountry))) {
    return { description, percentage: 0, notSubject: true, reverseCharge };
  }
  if (buyerCountry === 'ES') {
    return { reason: 'spanish_sale_without_tax', detail: 'A buyer in Spain was charged no VAT' };
  }
  return {
    reason: 'unsupported_tax',
    detail: `No tax charged to a buyer in ${buyerCountry ?? 'an unknown country'} without reverse charge`,
  };
}

/** The note that shows what the buyer was actually charged. */
export function originalChargeNote(facts: Pick<ChargeFacts, 'amount' | 'currency' | 'rate'>): string | null {
  if (facts.currency.toLowerCase() === 'eur') return null;
  const sourceName: Record<string, string> = {
    stripe: 'Stripe',
    'stripe+ecb': 'Stripe and the European Central Bank',
    ecb: 'European Central Bank',
    none: 'none',
  };
  return (
    `Original charge: ${formatOriginal(facts.amount, facts.currency)}. ` +
    `Exchange rate: 1 ${facts.currency.toUpperCase()} = ${facts.rate.rate.toFixed(6)} EUR ` +
    `(${sourceName[facts.rate.source]}, ${facts.rate.date}).`
  );
}

/**
 * The charge in euros, converted once: each line's share is the converted
 * running gross up to it, less the converted running gross before it, so the
 * lines add up to the whole charge converted at its rate, to the cent, rather
 * than to the sum of lines converted and rounded one by one. Each line's
 * gross is then split into base and VAT (`splitGross`).
 */
function eurLines(sources: Array<{ line: ChargeLineFact; classified: ClassifiedLine }>, facts: ChargeFacts): InvoiceLine[] {
  const eurCents = (minor: number) => Math.round(toEur(minor, facts.currency, facts.rate.rate) * 100);
  let runningMinor = 0;
  let convertedSoFar = 0;
  return sources.map(({ line, classified: { description, percentage, notSubject } }) => {
    runningMinor += grossMinor(line);
    const converted = eurCents(runningMinor);
    const { base, tax } = splitGross(converted - convertedSoFar, percentage, notSubject);
    convertedSoFar = converted;
    return { description, base: base / 100, percentage, notSubject, tax: tax / 100 };
  });
}

export function planInvoice(facts: ChargeFacts, options: PlanOptions = {}): InvoicePlan {
  const sources: Array<{ line: ChargeLineFact; classified: ClassifiedLine }> = [];
  for (const line of facts.lines) {
    if (line.amount === 0) continue;
    const result = classifyLine(line, facts, options);
    if ('reason' in result) return { kind: 'needs_attention', ...result };
    sources.push({ line, classified: result });
  }
  const classified = sources.map((s) => s.classified);
  if (classified.length === 0) return { kind: 'needs_attention', reason: 'unsupported_tax', detail: 'No line with an amount to invoice' };
  const notSubject = classified.filter((l) => l.notSubject);
  if (notSubject.length > 0 && notSubject.length < classified.length) {
    return { kind: 'needs_attention', reason: 'mixed_tax_treatment', detail: 'Lines with Spanish VAT and lines not subject on one charge' };
  }

  const id = buyerIdentifier(facts.buyer);
  const name = facts.buyer.name?.trim() || null;
  const lines = eurLines(sources, facts);
  const note =
    [classified.some((l) => l.foreignVat) ? FOREIGN_VAT_AS_SPANISH_NOTE : null, originalChargeNote(facts)].filter(Boolean).join(' ') || null;
  const common = { email: facts.buyer.email || null, address: facts.buyer.address };

  if (id) {
    if (!name) return { kind: 'needs_attention', reason: 'incomplete_recipient', detail: 'A full invoice needs the buyer name' };
    return { kind: 'issue', type: 'full', buyer: { ...common, name: name.slice(0, 120), id }, lines, note };
  }
  if (classified.some((l) => l.reverseCharge)) {
    return {
      kind: 'needs_attention',
      reason: 'unidentified_buyer_reverse_charge',
      detail: 'Stripe applied the reverse charge but the charge carries no VAT number',
    };
  }
  const total = invoiceTotals(lines).total;
  if (total > SIMPLIFIED_LIMIT_EUR) {
    return { kind: 'needs_attention', reason: 'simplified_over_limit', detail: `${total} EUR is above the simplified-invoice limit` };
  }
  // A simplified invoice never identifies the buyer: the name only, for the PDF.
  return { kind: 'issue', type: 'simplified', buyer: { ...common, name, id: null }, lines, note };
}

export interface LineTotals extends InvoiceLine {
  tax: number;
  total: number;
}

export interface InvoiceTotals {
  lines: LineTotals[];
  /** One entry per VAT rate of the taxed lines. */
  vat: Array<{ percentage: number; base: number; tax: number }>;
  /** The sum of the lines not subject, euros. */
  notSubject: number;
  total: number;
}

/**
 * Tax and totals of a set of lines, rounded the one way the provider body and
 * the PDF both use: the tax per line, to the cent (the line's own `tax` when
 * it carries one), and every sum from those.
 */
export function invoiceTotals(lines: InvoiceLine[]): InvoiceTotals {
  const withTax = lines.map((l) => {
    const tax = l.notSubject ? 0 : (l.tax ?? round2((l.base * l.percentage) / 100));
    return { ...l, tax, total: round2(l.base + tax) };
  });
  const vat = new Map<number, { percentage: number; base: number; tax: number }>();
  for (const l of withTax) {
    if (l.notSubject) continue;
    const entry = vat.get(l.percentage) ?? { percentage: l.percentage, base: 0, tax: 0 };
    entry.base = round2(entry.base + l.base);
    entry.tax = round2(entry.tax + l.tax);
    vat.set(l.percentage, entry);
  }
  return {
    lines: withTax,
    vat: [...vat.values()],
    notSubject: round2(withTax.filter((l) => l.notSubject).reduce((s, l) => s + l.base, 0)),
    total: round2(withTax.reduce((s, l) => s + l.total, 0)),
  };
}

export interface RefundFact {
  refundId: string;
  /** Minor units of the charge currency. */
  amount: number;
  created: number;
}

export type CorrectivePlan =
  | { kind: 'issue'; code: 'R1' | 'R5'; full: boolean; lines: InvoiceLine[]; note: string | null }
  | { kind: 'over_refund'; detail: string };

/**
 * The corrective for one refund, by differences (TicketBAI type I), at the
 * original charge's rate: each original line negated, scaled to the share
 * refunded. R5 corrects a simplified invoice, R1 a full one.
 *
 * The share is taken of each line's gross (base + VAT, in euros), then split
 * into base and VAT the way the invoice was (`splitGross`), so a full refund
 * takes back exactly the invoice's base, VAT and total.
 *
 * Partial refunds are tracked against what is left on the charge:
 * `refundedBefore` is what earlier refunds took, and each line's share is the
 * difference between the cumulative shares after and before this refund, so
 * the correctives of a charge refunded in pieces add up to its invoice to the
 * cent. A refund past what is left is not issued (`over_refund`).
 */
function correctiveLines(lines: InvoiceLine[], amount: number, refundedBefore: number, after: number): InvoiceLine[] {
  // The invoice's gross per line, in cents, and running totals of it.
  const gross = lines.map((l) => Math.round((l.base + (l.tax ?? 0)) * 100));
  const running = gross.map((_, i) => gross.slice(0, i + 1).reduce((s, g) => s + g, 0));
  // What a refunded share of `refunded` minor units takes from each line, in cents:
  // the whole invoice's gross scaled once, spread over the lines by running totals,
  // so the lines add up to the scaled whole and a full refund takes every line whole.
  const taken = (refunded: number) =>
    lines.map((l, i) => {
      const lineGross = Math.round((running[i] * refunded) / amount) - (i === 0 ? 0 : Math.round((running[i - 1] * refunded) / amount));
      return { gross: lineGross, base: splitGross(lineGross, l.percentage, l.notSubject).base };
    });
  const before = taken(refundedBefore);
  const now = taken(after);
  const negative = (cents: number) => (cents === 0 ? 0 : -cents / 100);
  return lines.map((line, i) => {
    const grossCents = now[i].gross - before[i].gross;
    const baseCents = now[i].base - before[i].base;
    return {
      description: `Refund - ${line.description}`,
      base: negative(baseCents),
      percentage: line.percentage,
      notSubject: line.notSubject,
      tax: negative(grossCents - baseCents),
    };
  });
}

/** A line stored without its tax: its base scaled, the tax left to `invoiceTotals`, as such lines were invoiced. */
function legacyCorrectiveLines(lines: InvoiceLine[], shareBefore: number, shareAfter: number): InvoiceLine[] {
  return lines.map((line) => ({
    description: `Refund - ${line.description}`,
    base: -round2(round2(line.base * shareAfter) - round2(line.base * shareBefore)),
    percentage: line.percentage,
    notSubject: line.notSubject,
  }));
}

export function planCorrective(
  original: { type: InvoiceType; lines: InvoiceLine[]; amount: number; currency: string; rate: EurRate },
  refundedBefore: number,
  refund: RefundFact
): CorrectivePlan {
  const after = refundedBefore + refund.amount;
  if (refund.amount <= 0 || after > original.amount) {
    return {
      kind: 'over_refund',
      detail: `Refund of ${formatOriginal(refund.amount, original.currency)} with ${formatOriginal(original.amount - refundedBefore, original.currency)} left on the charge`,
    };
  }
  const lines = original.lines.some((l) => l.tax === undefined)
    ? legacyCorrectiveLines(original.lines, refundedBefore / original.amount, after / original.amount)
    : correctiveLines(original.lines, original.amount, refundedBefore, after);
  const refunded = formatOriginal(refund.amount, original.currency);
  const note =
    original.currency.toLowerCase() === 'eur'
      ? null
      : `Refund of ${refunded}, at the original charge's rate: 1 ${original.currency.toUpperCase()} = ${original.rate.rate.toFixed(6)} EUR.`;
  return {
    kind: 'issue',
    code: original.type === 'simplified' ? 'R5' : 'R1',
    full: refundedBefore === 0 && refund.amount === original.amount,
    lines,
    note,
  };
}
