import { createHmac, timingSafeEqual } from 'node:crypto';
import { invoiceTotals, type InvoiceBuyer, type InvoiceLine, type InvoiceType } from './invoice-plan';

/**
 * The Verifacti connector: TicketBAI (Bizkaia, Batuz LROE 240) through
 * Verifacti's API (https://www.verifacti.com/tb-docs). It maps a planned
 * document (`invoice-plan.ts`) to Verifacti's body, sends it, and reads back
 * the answer Batuz gave. Everything that decides what is invoiced lives in
 * `invoice-plan.ts`; everything that stores it in `ticketbai-invoicing.ts`.
 *
 * What the sandbox showed, and this connector relies on:
 * - Verifacti takes our own series and numbers. It does not stop a number
 *   sent twice under two idempotency keys: it answers 200 with a QR, and
 *   Batuz then rejects the record as a duplicate. So the number is reserved
 *   before the call, and the key is built from the charge or refund id only.
 * - `Idempotency-Key` replays the same answer for 24 hours, and refuses (422)
 *   the same key with a different body.
 * - A 200 is `Pendiente`, not accepted: the answer (`Correcto`, …) comes a
 *   few seconds later, by webhook or `GET /ticketbai/status`.
 * - `fecha_expedicion` must be today (Spanish time); an operation on an
 *   earlier day goes in `fecha_operacion`.
 * - An EU business is not subject (RL) and named by `id_otro` type 02;
 *   `especial.inversion_sujeto_pasivo` is ignored there, so it is not sent.
 */

export interface VerifactiConfig {
  apiKey: string;
  baseUrl: string;
  /** Put in front of every series, to keep one environment's numbers apart from another's on a shared test NIF. */
  seriesPrefix: string;
  live: boolean;
}

const DEFAULT_BASE_URL = 'https://api.verifacti.com';

/**
 * The Verifacti settings, or null when TicketBAI invoicing is off here. Off
 * unless `TICKETBAI_INVOICING=on` and `VERIFACTI_API_KEY` are both set. Any key
 * but a test one (`vf_test_…`) is live, and refused unless
 * `VERIFACTI_ALLOW_LIVE=true`, so no environment registers a real invoice
 * with the Hacienda by accident.
 */
export function verifactiConfig(env: NodeJS.ProcessEnv = process.env): VerifactiConfig | null {
  if (env.TICKETBAI_INVOICING?.trim() !== 'on') return null;
  const apiKey = env.VERIFACTI_API_KEY?.trim();
  if (!apiKey) return null;
  const live = !apiKey.startsWith('vf_test_');
  if (live && env.VERIFACTI_ALLOW_LIVE !== 'true') {
    throw new Error('A live Verifacti key is set without VERIFACTI_ALLOW_LIVE=true');
  }
  return {
    apiKey,
    baseUrl: (env.VERIFACTI_API_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    seriesPrefix: (env.VERIFACTI_SERIES_PREFIX?.trim() ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
    live,
  };
}

/** Where a TicketBAI record stands, provider-neutral. */
export type RecordState = 'pending' | 'accepted' | 'accepted_with_errors' | 'rejected' | 'cancelled';

/**
 * Verifacti's `estado` as one of ours. The Hacienda's transient errors are
 * retried by Verifacti, so they stay pending; an unknown word stays pending
 * too (and is read again), rather than being taken for accepted.
 */
export function recordState(estado: string | null | undefined): RecordState {
  switch ((estado ?? '').trim().toLowerCase()) {
    case 'correcto':
      return 'accepted';
    case 'aceptado con errores':
      return 'accepted_with_errors';
    case 'anulada':
    case 'anulado':
      return 'cancelled';
    case 'incorrecto':
    case 'duplicado':
    case 'no registrado':
    case 'factura inexistente':
      return 'rejected';
    default:
      return 'pending';
  }
}

export class VerifactiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'VerifactiError';
  }

  /** Whether sending the same request again later could succeed. */
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500 || this.status === 409 || this.status === 429;
  }
}

/** The date Verifacti and Batuz count in: today in Spain, `DD-MM-YYYY`. */
export function spanishDate(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')}`;
}

/** One TicketBAI document as this connector sends it. */
export interface TicketbaiDocument {
  series: string;
  number: string;
  /** `DD-MM-YYYY`, the day it is issued (today when sent). */
  issueDate: string;
  /** `DD-MM-YYYY`, the day of the charge or refund, when it is not the issue date. */
  operationDate: string | null;
  type: InvoiceType;
  buyer: InvoiceBuyer;
  lines: InvoiceLine[];
  /** A corrective's code and the invoice it corrects. */
  corrects?: { code: 'R1' | 'R5'; series: string; number: string; issueDate: string } | null;
}

const money = (n: number) => n.toFixed(2);

/** `POST /ticketbai/create`'s body for one document. */
export function createBody(doc: TicketbaiDocument): Record<string, unknown> {
  const totals = invoiceTotals(doc.lines);
  // The first line sold, not a credit Stripe lists first (the "Unused time" of a plan change).
  const description = ((doc.lines.find((l) => l.base > 0) ?? doc.lines[0])?.description ?? 'Antwork').slice(0, 250);
  const buyer: Record<string, unknown> = {};
  if (doc.type === 'full' && doc.buyer.id) {
    buyer.nombre = doc.buyer.name ?? '';
    if (doc.buyer.id.kind === 'nif') buyer.nif = doc.buyer.id.nif;
    else {
      buyer.id_otro = {
        codigo_pais: doc.buyer.id.country,
        // 02: an EU VAT number (checked against VIES); 04: an official ID issued by the buyer's country.
        id_type: doc.buyer.id.kind === 'eu_vat' ? '02' : '04',
        id: doc.buyer.id.number.slice(0, 20),
      };
    }
  }
  return {
    serie: doc.series,
    numero: doc.number,
    fecha_expedicion: doc.issueDate,
    ...(doc.operationDate && doc.operationDate !== doc.issueDate ? { fecha_operacion: doc.operationDate } : {}),
    descripcion: description,
    simplificada: doc.type === 'simplified',
    ...buyer,
    tipo_operacion: 'servicios',
    lineas: totals.lines.map((l) => ({
      descripcion: l.description.slice(0, 250),
      cantidad: '1',
      importe_unitario: money(l.base),
      importe_total: money(l.total),
    })),
    ...(totals.vat.length > 0
      ? {
          desglose_iva: totals.vat.map((v) => ({
            base_imponible: money(v.base),
            tipo_impositivo: String(v.percentage),
            cuota_impuesto: money(v.tax),
          })),
        }
      : {}),
    ...(totals.notSubject !== 0 ? { no_sujeta: { causa: 'RL', importe: money(totals.notSubject) } } : {}),
    importe_total: money(totals.total),
    ...(doc.corrects
      ? {
          rectificativa: { codigo: doc.corrects.code, tipo: 'I' },
          rectificadas_sustituidas: [{ serie: doc.corrects.series, numero: doc.corrects.number, fecha_expedicion: doc.corrects.issueDate }],
        }
      : {}),
  };
}

export interface CreatedRecord {
  uuid: string;
  tbai: string | null;
  url: string | null;
  /** The QR as a base64 PNG. */
  qr: string | null;
  state: RecordState;
}

export interface RecordStatus {
  state: RecordState;
  tbai: string | null;
  url: string | null;
  qr: string | null;
  error: string | null;
}

/** The calls `ticketbai-invoicing.ts` makes, so tests can stand in for Verifacti. */
export interface TicketbaiProvider {
  /** The prefix every series gets here. */
  seriesPrefix: string;
  create(body: Record<string, unknown>, idempotencyKey: string): Promise<CreatedRecord>;
  cancel(invoice: { series: string; number: string; issueDate: string }, idempotencyKey: string): Promise<CreatedRecord>;
  status(uuid: string): Promise<RecordStatus>;
  /** The invoice registered under this series, number and date; null when there is none. */
  find(invoice: { series: string; number: string; issueDate: string }): Promise<RecordStatus | null>;
}

const TIMEOUT_MS = 20_000;

type FetchLike = typeof fetch;

export function verifactiProvider(config: VerifactiConfig, fetchImpl: FetchLike = fetch): TicketbaiProvider {
  async function call(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetchImpl(`${config.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new VerifactiError(0, `Verifacti unreachable: ${error instanceof Error ? error.message : String(error)}`);
    }
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // error-reporting: log-only — a non-JSON answer is reported below by its status.
      json = null;
    }
    if (!response.ok) {
      const message = (json as { error?: unknown; message?: unknown } | null)?.error ?? (json as { message?: unknown } | null)?.message ?? text;
      throw new VerifactiError(response.status, `Verifacti ${method} ${path} answered ${response.status}: ${String(message).slice(0, 400)}`);
    }
    return (json ?? {}) as Record<string, unknown>;
  }
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const status = (r: Record<string, unknown>): RecordStatus => ({
    state: recordState(str(r.estado)),
    tbai: str(r.tbai),
    url: str(r.url),
    qr: str(r.qr),
    error: str(r.mensaje_error),
  });
  const created = (r: Record<string, unknown>): CreatedRecord => {
    const uuid = str(r.uuid);
    if (!uuid) throw new VerifactiError(502, 'Verifacti answered without a record uuid');
    return { uuid, tbai: str(r.tbai), url: str(r.url), qr: str(r.qr), state: recordState(str(r.estado)) };
  };
  return {
    seriesPrefix: config.seriesPrefix,
    async create(body, idempotencyKey) {
      return created(await call('POST', '/ticketbai/create', body, idempotencyKey));
    },
    async cancel(invoice, idempotencyKey) {
      const body = { serie: invoice.series, numero: invoice.number, fecha_expedicion: invoice.issueDate };
      return created(await call('POST', '/ticketbai/cancel', body, idempotencyKey));
    },
    async status(uuid) {
      return status(await call('GET', `/ticketbai/status?uuid=${encodeURIComponent(uuid)}`));
    },
    async find(invoice) {
      try {
        const r = await call('POST', '/ticketbai/status', { serie: invoice.series, numero: invoice.number, fecha_expedicion: invoice.issueDate });
        return status(r);
      } catch (error) {
        if (error instanceof VerifactiError && error.status === 404) return null;
        throw error;
      }
    },
  };
}

/** One record of a Verifacti webhook notification (the body is an array of them). */
export interface WebhookRecord {
  uuid: string;
  state: RecordState;
  tbai: string | null;
  url: string | null;
  error: string | null;
}

/**
 * Whether `signature` (`X-Webhook-Signature`) is the HMAC-SHA256, in hex, of
 * the raw body under the webhook's secret. Constant-time.
 */
export function validWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const given = signature.trim().toLowerCase().replace(/^sha256=/, '');
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given, 'utf8'), Buffer.from(expected, 'utf8'));
}

/** The records of a webhook body; anything that is not one is left out. */
export function parseWebhookBody(rawBody: string): WebhookRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    // error-reporting: log-only — a malformed body is answered 400 by the route.
    return [];
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const out: WebhookRecord[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.uuid !== 'string' || !r.uuid) continue;
    out.push({
      uuid: r.uuid,
      state: recordState(typeof r.estado === 'string' ? r.estado : null),
      tbai: typeof r.tbai === 'string' ? r.tbai : null,
      url: typeof r.url === 'string' ? r.url : null,
      error: typeof r.mensaje_error === 'string' ? r.mensaje_error : null,
    });
  }
  return out;
}
