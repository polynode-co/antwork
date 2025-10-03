#!/usr/bin/env node

/**
 * Simple test script to verify Stripe integration
 * Run with: node scripts/test-stripe.js
 */

// Load environment variables from .env file
require('dotenv').config({ path: './.env' });

const Stripe = require('stripe');

// Check if STRIPE_SECRET_KEY is set
if (!process.env.STRIPE_SECRET_KEY) {
  console.error('❌ STRIPE_SECRET_KEY environment variable is not set');
  console.log('Please set your Stripe secret key in your environment variables');
  process.exit(1);
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-07-30.basil',
});

async function testStripeConnection() {
  console.log('🧪 Testing Stripe integration...\n');

  try {
    // Test 1: Verify API key by fetching account details
    console.log('1. Testing API key...');
    const account = await stripe.accounts.retrieve();
    console.log('✅ API key is valid');
    console.log(`   Account: ${account.business_profile?.name || 'N/A'}`);
    console.log(`   Mode: ${account.charges_enabled ? 'Live' : 'Test'}\n`);

    // Test 2: List products
    console.log('2. Fetching products...');
    const products = await stripe.products.list({ limit: 10 });
    console.log(`✅ Found ${products.data.length} products`);
    
    if (products.data.length > 0) {
      console.log('   Products:');
      products.data.forEach(product => {
        console.log(`   - ${product.name} (${product.id})`);
      });
    } else {
      console.log('   ⚠️  No products found. You may need to create products in your Stripe dashboard.');
    }
    console.log('');

    // Test 3: List prices
    console.log('3. Fetching prices...');
    const prices = await stripe.prices.list({ limit: 10 });
    console.log(`✅ Found ${prices.data.length} prices`);
    
    if (prices.data.length > 0) {
      console.log('   Prices:');
      prices.data.forEach(price => {
        const product = products.data.find(p => p.id === price.product);
        console.log(`   - ${product?.name || 'Unknown'} (${price.id}): $${price.unit_amount / 100}/${price.recurring?.interval || 'one-time'}`);
      });
    } else {
      console.log('   ⚠️  No prices found. You may need to create prices in your Stripe dashboard.');
    }
    console.log('');

    // Test 4: Check webhook endpoints
    console.log('4. Checking webhook endpoints...');
    const webhooks = await stripe.webhookEndpoints.list({ limit: 10 });
    console.log(`✅ Found ${webhooks.data.length} webhook endpoints`);
    
    if (webhooks.data.length > 0) {
      console.log('   Webhooks:');
      webhooks.data.forEach(webhook => {
        console.log(`   - ${webhook.url} (${webhook.status})`);
        console.log(`     Events: ${webhook.enabled_events.join(', ')}`);
      });
    } else {
      console.log('   ⚠️  No webhook endpoints found. You may need to set up webhooks.');
    }
    console.log('');

    console.log('🎉 Stripe integration test completed successfully!');
    console.log('\n📝 Next steps:');
    console.log('1. Create products and prices in your Stripe dashboard');
    console.log('2. Set up webhook endpoints');
    console.log('3. Update the PRICING_TIERS in src/services/stripeService.ts with your price IDs');
    console.log('4. Test the checkout flow in your application');

  } catch (error) {
    console.error('❌ Stripe test failed:', error.message);
    
    if (error.type === 'StripeAuthenticationError') {
      console.log('\n💡 This usually means your STRIPE_SECRET_KEY is invalid or expired.');
      console.log('   Please check your Stripe dashboard for the correct key.');
    } else if (error.type === 'StripePermissionError') {
      console.log('\n💡 This usually means your API key doesn\'t have the required permissions.');
      console.log('   Please check your Stripe dashboard for API key permissions.');
    }
    
    process.exit(1);
  }
}

// Run the test
testStripeConnection(); 