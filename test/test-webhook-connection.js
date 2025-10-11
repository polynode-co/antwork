#!/usr/bin/env node

/**
 * Webhook Connection Test Script
 * 
 * Tests that webhooks are properly configured and can reach your local server
 * 
 * Usage: node scripts/test-webhook-connection.js
 */

require('dotenv').config({ path: './.env' });

console.log('🔍 Testing Webhook Configuration...\n');

// Check environment variables
console.log('1️⃣  Checking environment variables...');
const requiredVars = {
  'STRIPE_SECRET_KEY': process.env.STRIPE_SECRET_KEY,
  'STRIPE_WEBHOOK_SECRET': process.env.STRIPE_WEBHOOK_SECRET,
  'NEXT_PUBLIC_APP_URL': process.env.NEXT_PUBLIC_APP_URL,
};

let hasErrors = false;

Object.entries(requiredVars).forEach(([key, value]) => {
  if (value) {
    console.log(`   ✅ ${key}: Set`);
  } else {
    console.log(`   ❌ ${key}: Missing`);
    hasErrors = true;
  }
});

if (hasErrors) {
  console.log('\n❌ Missing required environment variables. Please check your .env file.\n');
  process.exit(1);
}

console.log('\n2️⃣  Webhook endpoint: http://localhost:3000/api/stripe/webhook');
console.log('   Expected webhook secret format: whsec_...');
console.log(`   Your webhook secret: ${process.env.STRIPE_WEBHOOK_SECRET?.substring(0, 15)}...`);

console.log('\n3️⃣  To test webhooks:');
console.log('   1. Make sure your dev server is running: npm run dev');
console.log('   2. In a separate terminal, run: stripe listen --forward-to localhost:3000/api/stripe/webhook');
console.log('   3. Complete a test checkout');
console.log('   4. Watch for webhook events in both terminals');

console.log('\n4️⃣  Events to watch for:');
console.log('   • checkout.session.completed → Creates initial subscription record');
console.log('   • customer.subscription.created → Confirms subscription creation');
console.log('   • customer.subscription.updated → Updates subscription status');
console.log('   • invoice.payment_succeeded → Confirms payment');

console.log('\n5️⃣  Common issues:');
console.log('   ❌ "No Firebase UID found" → Check that user is logged in before checkout');
console.log('   ❌ "No subscription found" → Check that Stripe CLI is running');
console.log('   ❌ "Webhook signature verification failed" → Update STRIPE_WEBHOOK_SECRET');

console.log('\n6️⃣  Debug checklist:');
console.log('   □ Dev server running (npm run dev)');
console.log('   □ Stripe CLI running (stripe listen...)');
console.log('   □ User is signed in before clicking subscribe');
console.log('   □ Webhook secret matches the one from Stripe CLI');
console.log('   □ Check terminal logs for 🔍 and ✅ messages');

console.log('\n📝 Next steps:');
console.log('   1. Complete a test subscription');
console.log('   2. Check your terminal for webhook logs');
console.log('   3. Look for: "✅ Checkout completed - subscription saved for user: [userId]"');
console.log('   4. If you don\'t see it, check the Stripe CLI terminal for errors\n');

// Try to make a test API call to verify Stripe connection
const Stripe = require('stripe');
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-07-30.basil',
});

console.log('7️⃣  Testing Stripe API connection...');
stripe.products.list({ limit: 1 })
  .then(() => {
    console.log('   ✅ Stripe API connection successful\n');
    console.log('🎉 Configuration looks good! Ready to test webhooks.\n');
  })
  .catch((error) => {
    console.log('   ❌ Stripe API connection failed:', error.message);
    console.log('\n⚠️  Check your STRIPE_SECRET_KEY\n');
  });

