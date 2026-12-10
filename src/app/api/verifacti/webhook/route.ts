import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { serverErrorResponse } from '@/lib/api-error';
import { stripeSecretKey } from '@/lib/billing/billing-off';
import { applyProviderStatuses } from '@/lib/billing/invoicing/ticketbai-invoicing';
import { parseWebhookBody, validWebhookSignature, verifactiConfig } from '@/lib/billing/invoicing/verifacti';

/**
 * Verifacti's webhook: Batuz's answer for each TicketBAI record, a few seconds
 * after it was sent (`billing/invoicing/ticketbai-invoicing.ts`). The body is
 * an array of records, signed with HMAC-SHA256 of the raw body under
 * `VERIFACTI_WEBHOOK_SECRET` in `X-Webhook-Signature`.
 *
 * Each answer is written on its document, then that charge is carried on (a
 * corrective that waited for its invoice, the email of an accepted one).
 * Applying an answer twice changes nothing, so Verifacti's retries (same
 * `X-Webhook-Id`) are harmless. A 4xx is never retried by Verifacti, so only a
 * bad signature or body gets one; a failure of ours answers 500 and is
 * retried. The reconcile cron reads any answer this misses.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const config = (() => {
    try {
      return verifactiConfig();
    } catch {
      // error-reporting: log-only — a live key without its switch; the invoicing code reports it where it runs.
      return null;
    }
  })();
  if (!config) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const secret = process.env.VERIFACTI_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: 'webhook_not_configured' }, { status: 503 });

  const raw = await request.text();
  if (!validWebhookSignature(raw, request.headers.get('x-webhook-signature'), secret)) {
    // error-reporting: log-only — unauthenticated traffic on a public endpoint.
    return NextResponse.json({ error: 'invalid_signature' }, { status: 401 });
  }
  const records = parseWebhookBody(raw);
  if (records.length === 0) return NextResponse.json({ error: 'no_records' }, { status: 400 });

  try {
    const key = stripeSecretKey();
    const stripe = key ? new Stripe(key, { apiVersion: '2026-11-18.endive' }) : null;
    // No settle wait here: Verifacti gives up on an answer slower than 10 s.
    const { applied } = await applyProviderStatuses(stripe, records, { settleMs: 0 });
    return NextResponse.json({ received: records.length, applied });
  } catch (error) {
    return serverErrorResponse(error, 'api.verifacti.webhook', { body: { error: 'webhook_failed' } });
  }
}
