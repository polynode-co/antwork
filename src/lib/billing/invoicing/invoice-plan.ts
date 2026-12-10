import { formatOriginal, toEur, type EurRate } from './exchange-rate';

/**
 * The invoice for one paid Stripe charge, and the corrective for one of its
 * refunds, decided without any provider in sight. Pure: the Stripe objects are
 * read into `ChargeFacts` first (`ticketbai-invoicing.ts`), so every fiscal
 * decision here can be tested alone, and the provider connector
 * (`verifacti.ts`) only maps the plan to its own body.
 *
 * Every amount is in euros at the charge's rate (`exchange-rate.ts`); a note
 * keeps the amount and currency actually charged. The tax treatment follows
 * what Stripe Tax decided for each line:
 *
 * | Stripe charged                          | Line                                      |
 * |-----------------------------------------|-------------------------------------------|
 * | Spanish VAT                             | IVA at that rate                          |
 * | No tax, reverse charge (EU business)    | not subject by place of supply (RL)       |
 * | No tax, buyer outside the EU            | not subject by place of supply (RL)       |
 *
 * Who the invoice names: a buyer with a tax ID gets a full invoice naming them
 * by NIF, EU VAT number or other tax ID. A buyer without one gets a simplified
 * invoice, which TicketBAI also accepts for a sale not subject by place of
 * supply. Anything else (another EU country's VAT, a Spanish sale without
 * VAT, a full invoice without the buyer's name) is not guessed: it comes back
 * as `needs_attention` with the reason, for an admin to settle, and no
 * invoice number is spent on it.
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

interface ClassifiedLine extends InvoiceLine {
  reverseCharge: boolean;
}

function classifyLine(line: ChargeLineFact, facts: ChargeFacts): ClassifiedLine | { reason: NeedsAttentionReason; detail: string } {
  const charged = line.taxes.filter((t) => t.amount > 0);
  const taxMinor = line.taxes.reduce((s, t) => s + t.amount, 0);
  const baseMinor = line.taxInclusive ? line.amount - taxMinor : line.amount;
  const base = toEur(baseMinor, facts.currency, facts.rate.rate);
  const description = lineDescription(line);
  const buyerCountry = facts.buyer.address?.country ?? null;

  if (charged.length > 1) {
    return { reason: 'unsupported_tax', detail: `Several taxes on one line: ${charged.map((t) => `${t.country ?? '?'} ${t.percentage}%`).join(', ')}` };
  }
  if (charged.length === 1) {
    const tax = charged[0];
    const country = tax.country ?? buyerCountry;
    if (country === 'ES') return { description, base, percentage: tax.percentage, notSubject: false, reverseCharge: false };
    if (country && EU_COUNTRIES.has(country)) {
      // OSS: TicketBAI files it as not subject with foreign VAT (cause IE), a shape not yet proven in the sandbox.
      return { reason: 'other_eu_vat', detail: `VAT of ${country} charged at ${tax.percentage}% (OSS)` };
    }
    return { reason: 'unsupported_tax', detail: `Tax charged for ${country ?? 'an unknown country'} at ${tax.percentage}%` };
  }

  // No tax on the line.
  const reverseCharge = line.taxes.some((t) => t.taxabilityReason === 'reverse_charge');
  if (reverseCharge || (buyerCountry && !EU_COUNTRIES.has(buyerCountry))) {
    return { description, base, percentage: 0, notSubject: true, reverseCharge };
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

export function planInvoice(facts: ChargeFacts): InvoicePlan {
  const classified: ClassifiedLine[] = [];
  for (const line of facts.lines) {
    if (line.amount === 0) continue;
    const result = classifyLine(line, facts);
    if ('reason' in result) return { kind: 'needs_attention', ...result };
    classified.push(result);
  }
  if (classified.length === 0) return { kind: 'needs_attention', reason: 'unsupported_tax', detail: 'No line with an amount to invoice' };
  const notSubject = classified.filter((l) => l.notSubject);
  if (notSubject.length > 0 && notSubject.length < classified.length) {
    return { kind: 'needs_attention', reason: 'mixed_tax_treatment', detail: 'Lines with Spanish VAT and lines not subject on one charge' };
  }

  const id = buyerIdentifier(facts.buyer);
  const name = facts.buyer.name?.trim() || null;
  const lines: InvoiceLine[] = classified.map(({ description, base, percentage, notSubject: ns }) => ({ description, base, percentage, notSubject: ns }));
  const note = originalChargeNote(facts);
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
 * the PDF both use: the tax per line, to the cent, and every sum from those.
 */
export function invoiceTotals(lines: InvoiceLine[]): InvoiceTotals {
  const withTax = lines.map((l) => {
    const tax = l.notSubject ? 0 : round2((l.base * l.percentage) / 100);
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
 * original charge's rate: each original line with a negative base, scaled to
 * the share refunded. R5 corrects a simplified invoice, R1 a full one.
 *
 * Partial refunds are tracked against what is left on the charge:
 * `refundedBefore` is what earlier refunds took, and each line's share is the
 * difference between the cumulative shares after and before this refund, so
 * the correctives of a charge refunded in pieces add up to its invoice to the
 * cent. A refund past what is left is not issued (`over_refund`).
 */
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
  const shareBefore = refundedBefore / original.amount;
  const shareAfter = after / original.amount;
  const lines = original.lines.map((line) => ({
    description: `Refund - ${line.description}`,
    base: -round2(round2(line.base * shareAfter) - round2(line.base * shareBefore)),
    percentage: line.percentage,
    notSubject: line.notSubject,
  }));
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
