#!/usr/bin/env node

/**
 * 
 * This script creates/updates webhook endpoints for loc, dev, and stg environments.
 * All environments use the same sandbox Stripe account.
 * 
 * 
 * Env vars required:
 * - STRIPE_SECRET_KEY: Your Stripe secret key (sk_test_xxx for sandbox - used by loc, dev, stg)
 * - APP_URL: App URL for local environment (e.g. https://your-ngrok-url.ngrok-free.dev)
 * 
 * Optional env vars:
 * - STRIPE_WEBHOOK_DESCRIPTION: Base description for endpoints (default: "Antwork webhook endpoint")
 * - STRIPE_API_VERSION: API version to lock the endpoint to (e.g. 2025-07-30.basil)
 * 
 * Usage:
 *   # For local development, set APP_URL in .env.local (recommended - Next.js convention, gitignored):
 *   
 *   # Or pass inline:
 * 
 * Notes:
 * - URLs are constructed as: https://${env}.antwork.io (for dev and stg)
 * - For loc: uses APP_URL environment variable
 * - The webhook URL for each environment will be: ${baseUrl}/api/stripe/webhook
 * - If an endpoint with the exact same URL already exists, this script will update its enabled events.
 * - On creation, Stripe returns a webhook secret in the console output.
 * - Copy the webhook secret (whsec_...) and add it to your environment as STRIPE_WEBHOOK_SECRET_<ENV>.
 * - For existing endpoints, the secret is not returned (Stripe only shows it on creation).
 * - prd environment is not included (uses a different Stripe account).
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

// Minimum events to support subscriptions, checkout, and invoices
const DESIRED_EVENTS = [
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

/**
 * Setup webhook endpoint for a single environment
 */
async function setupWebhookForEnvironment(stripe, env, baseUrl, baseDescription, apiVersion) {
  if (!baseUrl || !/^https?:\/\//.test(baseUrl)) {
    throw new Error(`Base URL for ${env} is required and must be a valid http(s) URL`);
  }

  // Ensure no trailing slash and append Next.js webhook path
  const normalized = baseUrl.replace(/\/$/, '');
  const webhookUrl = `${normalized}/api/stripe/webhook`;
  const description = `${baseDescription} (${env})`;

  // Find existing endpoint by URL
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
  const existing = endpoints.data.find((e) => e.url === webhookUrl);

  if (existing) {
    // Merge events without duplicates
    const merged = Array.from(new Set([...(existing.enabled_events || []), ...DESIRED_EVENTS]));
    const updated = await stripe.webhookEndpoints.update(existing.id, {
      enabled_events: merged,
      description,
    });

    console.log(`\n✅ [${env.toUpperCase()}] Webhook endpoint updated:`);
    console.log(`  id: ${updated.id}`);
    console.log(`  url: ${updated.url}`);
    console.log(`  events: ${JSON.stringify(updated.enabled_events, null, 2)}`);
    console.log(`  Note: Secret is only returned on creation. Keep your existing STRIPE_WEBHOOK_SECRET_${env.toUpperCase()}.`);
    return { env, id: updated.id, url: updated.url, secret: null };
  }

  // Create new endpoint
  const createParams = {
    url: webhookUrl,
    enabled_events: DESIRED_EVENTS,
    description,
  };
  if (apiVersion) {
    createParams.api_version = apiVersion;
  }

  const created = await stripe.webhookEndpoints.create(createParams);

  console.log(`\n✅ [${env.toUpperCase()}] Webhook endpoint created:`);
  console.log(`  id: ${created.id}`);
  console.log(`  url: ${created.url}`);
  console.log(`  events: ${JSON.stringify(created.enabled_events, null, 2)}`);
  if (created.secret) {
    console.log(`  🔐 Save this webhook secret securely (STRIPE_WEBHOOK_SECRET_${env.toUpperCase()}):`);
    console.log(`  ${created.secret}`);
  } else {
    console.log(`  ⚠️  No secret returned by Stripe. (This is unusual for creation)`);
  }
  return { env, id: created.id, url: created.url, secret: created.secret };
}

(async () => {
  try {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    const baseDescription = process.env.STRIPE_WEBHOOK_DESCRIPTION || 'Antwork webhook endpoint';
    const apiVersion = process.env.STRIPE_API_VERSION; // optional

    if (!secretKey) {
      throw new Error('STRIPE_SECRET_KEY is required');
    }

    const stripe = new Stripe(secretKey, { apiVersion: apiVersion || undefined });

    // Define environments to process (loc, dev, stg - all use same sandbox account)
    const environments = ['loc', 'dev', 'stg'];

    const results = [];

    for (const env of environments) {
      let baseUrl;
      
      if (env === 'loc') {
        // For loc, use APP_URL environment variable
        baseUrl = process.env.APP_URL;
        if (!baseUrl) {
          console.warn(`⚠️  [${env.toUpperCase()}] Skipping: APP_URL not set`);
          continue;
        }
      } else {
        // For dev and stg, construct URL from environment name
        baseUrl = `https://${env}.antwork.io`;
      }

      try {
        const result = await setupWebhookForEnvironment(
          stripe,
          env,
          baseUrl,
          baseDescription,
          apiVersion
        );
        results.push(result);
      } catch (err) {
        console.error(`❌ [${env.toUpperCase()}] Failed to setup webhook:`, err.message);
        // Continue with other environments even if one fails
      }
    }

    if (results.length === 0) {
      console.error('\n❌ No webhooks were created.');
      if (!process.env.APP_URL) {
        console.error('   For loc: APP_URL environment variable is required');
      }
      process.exit(1);
    }

    console.log(`\n📊 Summary: ${results.length} webhook endpoint(s) processed`);
  } catch (err) {
    console.error('❌ Failed to setup Stripe webhooks:', err.message);
    process.exit(1);
  }
})();
