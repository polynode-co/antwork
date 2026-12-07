import type { components } from '@beel_es/sdk';
import { formatOriginal, toEur, type EurRate } from './exchange-rate';

/**
 * The BeeL. invoice for one paid Stripe charge, and the corrective for one of
 * its refunds. Pure: the Stripe objects are read into `ChargeFacts` first
 * (`beel-invoicing.ts`), so every fiscal decision here can be tested alone.
 *
 * What the invoice mirrors: the lines and the tax Stripe charged, with every
 * amount in euros at the charge's rate (`exchange-rate.ts`), and a note with
 * the amount and currency actually charged. The tax treatment follows what
 * Stripe Tax decided for each line:
 *
 * | Stripe charged                        | Line                                        |
 * |---------------------------------------|---------------------------------------------|
 * | Spanish VAT                           | IVA at that rate, regime 01                 |
 * | Another EU country's VAT (OSS)        | IVA at that rate, regime 17                 |
 * | No tax, reverse charge (EU business)  | 0 %, not subject (NO_SUJETA_LOCALIZACION)   |
 * | No tax, buyer outside the EU          | 0 %, not subject (NO_SUJETA_LOCALIZACION)   |
 *
 * Who the invoice names: a buyer with a tax ID gets a full invoice (STANDARD)
 * naming them by NIF, EU VAT number (NIF_IVA) or other tax ID
 * (OTHER_DOCUMENT). A buyer without one gets a simplified invoice, unless a
 * line is not subject by place of supply, which BeeL. only accepts on a full
 * invoice with an identified buyer. Anything else (no tax ID on such a sale,
 * an incomplete address, a tax this table does not cover) is not guessed: it
 * comes back as `needs_attention` with the reason, for an admin to settle.
 */

type Schemas = components['schemas'];
export type BeelInvoiceBody = Schemas['CreateInvoiceRequest'] & { external_ref: string };
export type BeelCorrectiveBody = Schemas['CreateCorrectiveInvoiceRequest'];
type Recipient = Schemas['Recipient'];
type Address = Schemas['Address'];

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

export interface BuyerFact {
  name: string | null;
  email: string | null;
  address: {
    line1: string | null;
    line2: string | null;
    postalCode: string | null;
    city: string | null;
    state: string | null;
    /** ISO alpha-2, upper case. */
    country: string | null;
  } | null;
  /** Stripe tax IDs: `type` as Stripe names it (`eu_vat`, `es_cif`, …), `value` as entered. */
  taxIds: Array<{ type: string; value: string }>;
}

export interface ChargeFacts {
  chargeId: string;
  stripeInvoiceId: string;
  currency: string;
  /** The charge, minor units. */
  amount: number;
  rate: EurRate;
  buyer: BuyerFact;
  lines: ChargeLineFact[];
}

/** One line of the issued invoice, kept with the charge so a refund corrects it at the same rate. */
export interface IssuedLine {
  description: string;
  /** Euros, before tax. */
  base: number;
  percentage: number;
  regimeKey: '01' | '17';
  exemption: 'NO_SUJETA_LOCALIZACION' | null;
}

export type NeedsAttentionReason =
  | 'unsupported_tax'
  | 'spanish_sale_without_tax'
  | 'unidentified_buyer_not_subject'
  | 'incomplete_recipient'
  | 'simplified_over_limit';

export type InvoicePlan =
  | { kind: 'issue'; body: BeelInvoiceBody; lines: IssuedLine[]; type: 'STANDARD' | 'SIMPLIFIED' }
  | { kind: 'needs_attention'; reason: NeedsAttentionReason; detail: string };

/** The EU Member States, by the ISO codes Stripe uses (Greece is GR). */
export const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

/** A simplified invoice above this needs an art. 4.2 activity (SIM-002); a SaaS subscription has none. */
export const SIMPLIFIED_LIMIT_EUR = 400;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The buyer's identifier, from the tax IDs Checkout collected. */
type BuyerId =
  | { kind: 'nif'; nif: string }
  | { kind: 'eu_vat'; number: string; country: string }
  | { kind: 'other'; number: string; country: string };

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

function fullAddress(buyer: BuyerFact): Address | null {
  const a = buyer.address;
  if (!a?.line1 || !a.city || !a.postalCode || !a.country) return null;
  return {
    street: [a.line1, a.line2].filter(Boolean).join(', '),
    postal_code: a.postalCode,
    city: a.city,
    province: a.state || a.city,
    country_code: a.country,
  };
}

/** "1 × Pro (at $19.00 / month)" → "1 × Pro": the price in the charge currency stays out of a euro invoice. */
export function lineDescription(line: ChargeLineFact): string {
  const base = line.description.replace(/\s*\(at [^)]*\)\s*$/, '').trim() || 'Antwork subscription';
  return line.discount > 0 ? `${base} (discount applied)` : base;
}

interface ClassifiedLine extends IssuedLine {
  notSubject: boolean;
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
    if (country === 'ES') return { description, base, percentage: tax.percentage, regimeKey: '01', exemption: null, notSubject: false };
    if (country && EU_COUNTRIES.has(country)) {
      return { description, base, percentage: tax.percentage, regimeKey: '17', exemption: null, notSubject: false };
    }
    return { reason: 'unsupported_tax', detail: `Tax charged for ${country ?? 'an unknown country'} at ${tax.percentage}%` };
  }

  // No tax on the line.
  const reverseCharge = line.taxes.some((t) => t.taxabilityReason === 'reverse_charge');
  if (reverseCharge || (buyerCountry && !EU_COUNTRIES.has(buyerCountry))) {
    return { description, base, percentage: 0, regimeKey: '01', exemption: 'NO_SUJETA_LOCALIZACION', notSubject: true };
  }
  if (buyerCountry === 'ES') {
    return { reason: 'spanish_sale_without_tax', detail: 'A buyer in Spain was charged no VAT' };
  }
  return {
    reason: 'unsupported_tax',
    detail: `No tax charged to a buyer in ${buyerCountry ?? 'an unknown country'} without reverse charge`,
  };
}

function lineBody(line: IssuedLine): BeelInvoiceBody['lines'][number] {
  return {
    description: line.description,
    quantity: 1,
    total_excluding_tax: line.base,
    // Antwork sells a service. TicketBAI refuses a line that does not say so.
    nature: 'SERVICES',
    main_tax: { type: 'IVA', percentage: line.percentage, regime_key: line.regimeKey },
    ...(line.exemption ? { exemption_reason: line.exemption } : {}),
    irpf_rate: 0,
  };
}

/** The note that shows what the buyer was actually charged. */
export function originalChargeNote(facts: Pick<ChargeFacts, 'amount' | 'currency' | 'rate'>): string | undefined {
  if (facts.currency.toLowerCase() === 'eur') return undefined;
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

  const id = buyerIdentifier(facts.buyer);
  const notSubject = classified.some((l) => l.notSubject);
  const name = facts.buyer.name?.trim() || null;
  const address = fullAddress(facts.buyer);
  const email = facts.buyer.email || undefined;

  let type: 'STANDARD' | 'SIMPLIFIED';
  let recipient: Recipient;
  if (id) {
    if (!name || !address) {
      return { kind: 'needs_attention', reason: 'incomplete_recipient', detail: 'A full invoice needs the buyer name and a complete address' };
    }
    type = 'STANDARD';
    recipient = {
      legal_name: name.slice(0, 120),
      ...(id.kind === 'nif'
        ? { nif: id.nif }
        : { alternative_id: { type: id.kind === 'eu_vat' ? 'NIF_IVA' : 'OTHER_DOCUMENT', number: id.number, country_code: id.country } }),
      address,
      ...(email ? { email } : {}),
    };
  } else if (notSubject) {
    return {
      kind: 'needs_attention',
      reason: 'unidentified_buyer_not_subject',
      detail: `A sale not subject to Spanish VAT needs a full invoice, and the buyer in ${facts.buyer.address?.country ?? 'an unknown country'} gave no tax ID`,
    };
  } else {
    const total = classified.reduce((s, l) => s + l.base * (1 + l.percentage / 100), 0);
    if (total > SIMPLIFIED_LIMIT_EUR) {
      return { kind: 'needs_attention', reason: 'simplified_over_limit', detail: `${round2(total)} EUR is above the simplified-invoice limit` };
    }
    type = 'SIMPLIFIED';
    // A simplified invoice never identifies the buyer: name and address only.
    recipient = {
      ...(name ? { legal_name: name.slice(0, 120) } : {}),
      ...(address ? { address } : {}),
      ...(email ? { email } : {}),
    };
  }

  const lines: IssuedLine[] = classified.map((line) => ({
    description: line.description,
    base: line.base,
    percentage: line.percentage,
    regimeKey: line.regimeKey,
    exemption: line.exemption,
  }));
  const note = originalChargeNote(facts);
  return {
    kind: 'issue',
    type,
    lines,
    body: {
      type,
      external_ref: facts.chargeId,
      recipient,
      lines: lines.map(lineBody),
      ...(note ? { notes: note } : {}),
      metadata: { stripe_charge_id: facts.chargeId, stripe_invoice_id: facts.stripeInvoiceId },
      options: { issue_directly: true },
    },
  };
}

export interface RefundFact {
  refundId: string;
  /** Minor units of the charge currency. */
  amount: number;
  reason: string | null;
  created: number;
}

/**
 * The corrective for one refund, at the original charge's rate: TOTAL when the
 * refund is the whole charge, otherwise PARTIAL with each original line scaled
 * down to the share refunded. R5 for a simplified original (the only code it
 * takes), R4 for a duplicate or fraudulent charge, R1 otherwise.
 */
export function planCorrective(
  original: { type: 'STANDARD' | 'SIMPLIFIED'; lines: IssuedLine[]; amount: number; currency: string; rate: EurRate },
  refund: RefundFact
): BeelCorrectiveBody {
  const code = original.type === 'SIMPLIFIED' ? 'R5' : refund.reason === 'duplicate' || refund.reason === 'fraudulent' ? 'R4' : 'R1';
  const total = refund.amount >= original.amount;
  const share = Math.min(1, refund.amount / original.amount);
  const refunded = formatOriginal(refund.amount, original.currency);
  const note =
    original.currency.toLowerCase() === 'eur'
      ? undefined
      : `Refund of ${refunded}, at the original charge's rate: 1 ${original.currency.toUpperCase()} = ${original.rate.rate.toFixed(6)} EUR.`;
  return {
    rectification_type: total ? 'TOTAL' : 'PARTIAL',
    rectification_code: code,
    reason: total ? 'Charge refunded in full' : `Charge refunded in part (${refunded})`,
    circumstance_date: new Date(refund.created * 1000).toISOString().slice(0, 10),
    ...(total
      ? {}
      : {
          lines: original.lines.map((line) => ({
            description: `Refund - ${line.description}`,
            quantity: -1,
            unit_price: round2(line.base * share),
            nature: 'SERVICES' as const,
            main_tax: { type: 'IVA' as const, percentage: line.percentage, regime_key: line.regimeKey },
            ...(line.exemption ? { exemption_reason: line.exemption } : {}),
            ...(original.type === 'STANDARD' ? { irpf_rate: 0 as const } : {}),
          })),
        }),
    external_ref: refund.refundId,
    ...(note ? { notes: note } : {}),
    metadata: { stripe_refund_id: refund.refundId },
    options: { issue_directly: true },
  };
}
