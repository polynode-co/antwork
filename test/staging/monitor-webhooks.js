#!/usr/bin/env node

/**
 * Monitor Webhook Events in Staging
 * 
 * Fetches recent webhook events from Stripe and displays their status.
 * Useful for verifying webhook delivery and debugging issues.
 * 
 * Usage:
 *   NEXT_PUBLIC_ENV=stg node test/staging/monitor-webhooks.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '..', '..', '.env') });
const Stripe = require('stripe');

if (!process.env.STRIPE_SECRET_KEY) {
  console.error('❌ STRIPE_SECRET_KEY environment variable is not set');
  process.exit(1);
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-07-30.basil',
});

async function monitorWebhooks() {
  console.log('🔍 Monitoring Webhook Events (Last 24 Hours)\n');
  console.log('='.repeat(70));

  try {
    // Fetch events from last 24 hours
    const oneDayAgo = Math.floor(Date.now() / 1000) - 24 * 60 * 60;
    
    const events = await stripe.events.list({
      created: { gte: oneDayAgo },
      limit: 100,
    });

    console.log(`\n📊 Found ${events.data.length} events in the last 24 hours\n`);

    if (events.data.length === 0) {
      console.log('⚠️  No events found. Make sure you have webhook activity.\n');
      return;
    }

    // Group events by type
    const eventsByType = {};
    events.data.forEach(event => {
      if (!eventsByType[event.type]) {
        eventsByType[event.type] = [];
      }
      eventsByType[event.type].push(event);
    });

    // Display events grouped by type
    Object.entries(eventsByType).forEach(([type, typeEvents]) => {
      console.log(`\n📋 ${type} (${typeEvents.length} events)`);
      console.log('-'.repeat(70));

      typeEvents.forEach(event => {
        const created = new Date(event.created * 1000).toLocaleString();
        const status = event.request?.id ? '✅ Processed' : '⚠️  Pending';
        
        console.log(`  ${status} | ${created} | ID: ${event.id}`);
        
        // Show delivery status if available
        if (event.pending_webhooks > 0) {
          console.log(`    ⚠️  ${event.pending_webhooks} pending webhook(s)`);
        }
      });
    });

    // Check for failed webhooks
    console.log('\n' + '='.repeat(70));
    console.log('\n🔍 Checking Webhook Delivery Status...\n');

    const webhookEndpoints = await stripe.webhookEndpoints.list({ limit: 10 });
    
    if (webhookEndpoints.data.length === 0) {
      console.log('⚠️  No webhook endpoints configured');
      return;
    }

    webhookEndpoints.data.forEach(endpoint => {
      console.log(`\n📡 Endpoint: ${endpoint.url}`);
      console.log(`   Status: ${endpoint.status}`);
      console.log(`   Enabled Events: ${endpoint.enabled_events.length}`);
      
      if (endpoint.status !== 'enabled') {
        console.log(`   ⚠️  Endpoint is not enabled!`);
      }
    });

    // Summary
    console.log('\n' + '='.repeat(70));
    console.log('\n📊 Summary:\n');
    console.log(`   Total Events: ${events.data.length}`);
    console.log(`   Event Types: ${Object.keys(eventsByType).length}`);
    console.log(`   Webhook Endpoints: ${webhookEndpoints.data.length}`);
    
    const failedEvents = events.data.filter(e => e.pending_webhooks > 0);
    if (failedEvents.length > 0) {
      console.log(`   ⚠️  Events with pending webhooks: ${failedEvents.length}`);
    } else {
      console.log(`   ✅ All events processed successfully`);
    }

    console.log('\n💡 To see more details, check Stripe Dashboard > Developers > Events\n');

  } catch (error) {
    console.error('❌ Error monitoring webhooks:', error.message);
    if (error.type === 'StripeAuthenticationError') {
      console.log('\n💡 Make sure your STRIPE_SECRET_KEY is valid.');
    }
    process.exit(1);
  }
}

// Run if executed directly
if (require.main === module) {
  monitorWebhooks().catch((error) => {
    console.error('❌ Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { monitorWebhooks };
