#!/usr/bin/env node

/**
 * Setup Stripe Webhook Endpoint
 * 
 * Env vars required:
 * - STRIPE_SECRET_KEY: Your Stripe secret key (avoid using a publishable key)
 * - STRIPE_WEBHOOK_URL: Full HTTPS URL to your deployed webhook (e.g. https://<domain>/api/stripe/webhook)
 * - STRIPE_WEBHOOK_DESCRIPTION (optional): Description for the endpoint
 * - STRIPE_API_VERSION (optional): API version to lock the endpoint to (e.g. 2023-10-16)
 * 
 * Usage:
 *   node scripts/setup-stripe-webhook.js
 * 
 * Notes:
 * - If an endpoint with the exact same URL already exists, this script will update its enabled events.
 * - On creation, Stripe returns a webhook secret. Capture and store it securely (e.g., Secret Manager) as STRIPE_WEBHOOK_SECRET.
 */

// Load environment variables from .env if present
try {
  require('dotenv').config({ path: require('path').resolve(__dirname, '..', '..', '.env') });
} catch {}

const Stripe = require('stripe');

(async () => {
  try {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    // Always derive webhook URL from NEXT_PUBLIC_URL_RUN
    const webhookUrl = (() => {
      const base = process.env.NEXT_PUBLIC_URL_RUN;
      if (!base) return undefined;
      // Ensure no trailing slash and append Next.js webhook path
      const normalized = base.replace(/\/$/, '');
      return `${normalized}/api/stripe/webhook`;
    })();
    const description = process.env.STRIPE_WEBHOOK_DESCRIPTION || 'PostPilot webhook endpoint';
    const apiVersion = process.env.STRIPE_API_VERSION; // optional

    if (!secretKey) {
      throw new Error('STRIPE_SECRET_KEY is required');
    }
    if (!webhookUrl || !/^https?:\/\//.test(webhookUrl)) {
      throw new Error('NEXT_PUBLIC_URL_RUN is required to construct webhook URL, and must be a valid http(s) URL');
    }

    const stripe = new Stripe(secretKey, { apiVersion: apiVersion || undefined });

    // Minimum events to support subscriptions, checkout, and invoices
    const desiredEvents = [
      // Checkout
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      // Subscriptions
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'customer.subscription.trial_will_end',
      // Invoices / billing
      'invoice.payment_succeeded',
      'invoice.payment_failed',
      'invoice.finalized',
      // Customers
      'customer.created',
      'customer.deleted',
    ];

    // Find existing endpoint by URL
    const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
    const existing = endpoints.data.find((e) => e.url === webhookUrl);

    if (existing) {
      // Merge events without duplicates
      const merged = Array.from(new Set([...(existing.enabled_events || []), ...desiredEvents]));
      const updated = await stripe.webhookEndpoints.update(existing.id, {
        enabled_events: merged,
        description,
      });

      console.log('✅ Webhook endpoint updated:');
      console.log(`  id: ${updated.id}`);
      console.log(`  url: ${updated.url}`);
      console.log(`  events: ${JSON.stringify(updated.enabled_events, null, 2)}`);
      console.log('Note: Secret is only returned on creation. Keep your existing STRIPE_WEBHOOK_SECRET.');
      return;
    }

    // Create new endpoint
    const createParams = {
      url: webhookUrl,
      enabled_events: desiredEvents,
      description,
    };
    if (apiVersion) {
      createParams.api_version = apiVersion;
    }

    const created = await stripe.webhookEndpoints.create(createParams);

    console.log('✅ Webhook endpoint created:');
    console.log(`  id: ${created.id}`);
    console.log(`  url: ${created.url}`);
    console.log(`  events: ${JSON.stringify(created.enabled_events, null, 2)}`);
    if (created.secret) {
      console.log('🔐 Save this webhook secret securely (STRIPE_WEBHOOK_SECRET):');
      console.log(`  ${created.secret}`);
    } else {
      console.log('No secret returned by Stripe. (This is unusual for creation)');
    }
  } catch (err) {
    console.error('❌ Failed to setup Stripe webhook:', err.message);
    process.exit(1);
  }
})();
