#!/usr/bin/env node

/**
 * Setup Stripe Webhook Endpoint
 * 
 * This script works for all environments (local, dev, prd):
 * - Uses NEXT_PUBLIC_APP_URL to construct the webhook URL
 * 
 * Env vars required:
 * - STRIPE_SECRET_KEY: Your Stripe secret key (sk_test_xxx for dev, sk_live_xxx for prd)
 * - NEXT_PUBLIC_APP_URL: Your app URL (e.g. https://your-ngrok-domain.ngrok-free.dev for local)
 * 
 * Optional env vars:
 * - NEXT_PUBLIC_URL_RUN: Fallback if NEXT_PUBLIC_APP_URL is not set
 * - STRIPE_WEBHOOK_DESCRIPTION: Description for the endpoint (default: "Antwork webhook endpoint")
 * - STRIPE_API_VERSION: API version to lock the endpoint to (e.g. 2025-07-30.basil)
 * 
 * Usage:
 *   # For local development:
 *   # Option 1: Set in .env.local (recommended - Next.js convention, gitignored)
 *   # NEXT_PUBLIC_APP_URL=https://your-ngrok-url.ngrok-free.dev
 *   
 *   # Option 2: Set in .env
 *   # NEXT_PUBLIC_APP_URL=https://your-ngrok-url.ngrok-free.dev
 *   
 *   # Option 3: Pass inline
 *   NEXT_PUBLIC_APP_URL=https://your-ngrok-url.ngrok-free.dev node scripts/stripe/setup-stripe-webhook.js
 *   
 *   # For dev/prod (NEXT_PUBLIC_APP_URL already set in .env or environment):
 *   node scripts/stripe/setup-stripe-webhook.js
 * 
 * Notes:
 * - The webhook URL will be: ${NEXT_PUBLIC_APP_URL}/api/stripe/webhook
 * - If an endpoint with the exact same URL already exists, this script will update its enabled events.
 * - On creation, Stripe returns a webhook secret in the console output.
 * - Copy the webhook secret (whsec_...) and add it to your environment as STRIPE_WEBHOOK_SECRET.
 * - For existing endpoints, the secret is not returned (Stripe only shows it on creation).
 */

// Load environment variables from .env.local (preferred for local) or .env
// Next.js convention: .env.local is for local overrides and is gitignored
// .env can be used for shared defaults or local-only if you prefer
const path = require('path');
const envLocalPath = path.resolve(__dirname, '..', '..', '.env.local');
const envPath = path.resolve(__dirname, '..', '..', '.env');

// Try .env.local first (Next.js convention), then .env
try {
  require('dotenv').config({ path: envLocalPath });
} catch {}
try {
  require('dotenv').config({ path: envPath });
} catch {}

const Stripe = require('stripe');

(async () => {
  try {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    // Derive webhook URL from NEXT_PUBLIC_APP_URL or NEXT_PUBLIC_URL_RUN (fallback)
    const webhookUrl = (() => {
      const base = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_URL_RUN;
      if (!base) return undefined;
      // Ensure no trailing slash and append Next.js webhook path
      const normalized = base.replace(/\/$/, '');
      return `${normalized}/api/stripe/webhook`;
    })();
    const description = process.env.STRIPE_WEBHOOK_DESCRIPTION || 'Antwork webhook endpoint';
    const apiVersion = process.env.STRIPE_API_VERSION; // optional

    if (!secretKey) {
      throw new Error('STRIPE_SECRET_KEY is required');
    }
    if (!webhookUrl || !/^https?:\/\//.test(webhookUrl)) {
      throw new Error('NEXT_PUBLIC_APP_URL (or NEXT_PUBLIC_URL_RUN) is required to construct webhook URL, and must be a valid http(s) URL');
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
