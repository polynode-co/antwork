import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { processWebhookEvent } from '@/lib/webhook-processing';
import { WEBHOOK_CONFIG, CRITICAL_WEBHOOK_EVENTS } from '@/lib/stripe-config';
import { reportServerError } from '@/lib/server-error-reporting';
import { stripeSecretKey } from '@/lib/billing/billing-off';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';

// Disable body parsing for webhook route to preserve raw body for signature verification
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  // Initialize Stripe only when the route is called
  const secretKey = stripeSecretKey();
  if (!secretKey) {
    return NextResponse.json(
      { error: 'Stripe configuration missing' },
      { status: 500 }
    );
  }

  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: 'Stripe webhook configuration missing' },
      { status: 500 }
    );
  }

  const stripe = new Stripe(secretKey, {
    apiVersion: '2026-11-18.endive',
  });

  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

  // Get raw body as text for signature verification
  // Next.js App Router preserves raw body when using request.text()
  const body = await request.text();
  const sig = request.headers.get('stripe-signature');

  if (!sig) {
    console.error('Webhook signature missing');
    return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, sig!, endpointSecret);
  } catch (err) {
    // error-reporting: log-only — unauthenticated internet noise on a public
    // endpoint
    // Kept as a plain log, not reported. Signature failures are overwhelmingly
    // unauthenticated internet noise hitting a public endpoint, and filing them
    // as exceptions would bury real defects under scanner traffic. If Stripe's
    // own deliveries start failing here it shows up as billing breakage, not as
    // an error-tracking issue.
    console.error('Webhook signature verification failed:', err);
    return NextResponse.json({ error: 'Webhook signature verification failed' }, { status: 400 });
  }

  // Debug logging for subscription events
  console.log(`[Webhook API] 📥 Received: ${event.type} (${event.id})`);
  if (event.type.includes('subscription')) {
    const sub = event.data.object as Stripe.Subscription;
    console.log(`[Webhook API] 📋 Subscription details:`, {
      id: sub.id,
      status: sub.status,
      cancel_at_period_end: sub.cancel_at_period_end,
      canceled_at: sub.canceled_at ? new Date(sub.canceled_at * 1000).toISOString() : null,
      cancellation_details: sub.cancellation_details,
    });
  }

  try {
    // Add timeout protection (Stripe expects response within 30 seconds)
    // We use 25 seconds to ensure we respond before Stripe times out
    
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Webhook processing timeout - exceeded ${WEBHOOK_CONFIG.TIMEOUT_MS / 1000} seconds`));
      }, WEBHOOK_CONFIG.TIMEOUT_MS);
    });

    // Race between processing and timeout
    await Promise.race([
      processWebhookEvent(event, stripe),
      timeoutPromise,
    ]);

    console.log(`[Webhook API] ✅ Completed: ${event.type} (${event.id})`);
    
    return NextResponse.json({ received: true });
  } catch (error) {
    const isTimeout = error instanceof Error && error.message.includes('timeout');
    const isCritical = (CRITICAL_WEBHOOK_EVENTS as readonly string[]).includes(event.type);

    // Reported rather than only logged: this handler returns a response on every
    // path, so nothing here ever throws far enough for a wrapper or the
    // process-level handlers to see it. A failed billing webhook was previously
    // visible only in Cloud Logging.
    await reportServerError(error, 'api.stripe_webhook', {
      eventType: event.type,
      eventId: event.id,
      isTimeout,
      isCritical,
    });

    // Timeout errors always return 200 to avoid Stripe seeing a gateway timeout
    if (isTimeout) {
      console.warn(`[Webhook API] ⏰ Timeout for ${event.type} (${event.id}) — returning 200 to avoid gateway timeout`);
      return NextResponse.json({ received: true, error: 'Webhook processing timeout' });
    }

    // Critical events return 500 so Stripe retries (up to 3 days with backoff)
    if (isCritical) {
      console.error(`[Webhook API] ❌ Critical event failed: ${event.type} (${event.id}) — returning 500 for Stripe retry`);
      return NextResponse.json(
        { received: false, error: 'Webhook processing failed' },
        { status: 500 }
      );
    }

    // Non-critical events return 200 to prevent unnecessary retries
    return NextResponse.json({ received: true, error: 'Webhook processing failed' });
  }
}
