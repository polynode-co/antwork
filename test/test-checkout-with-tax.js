#!/usr/bin/env node

/**
 * Test Stripe Checkout with Tax Calculation
 * 
 * This script creates a test checkout session WITHOUT a trial period
 * so you can see tax calculation in action.
 * 
 * Usage:
 *   node scripts/stripe/test-checkout-with-tax.js
 * 
 * Prerequisites:
 *   - STRIPE_SECRET_KEY must be set in your .env file
 *   - Stripe Tax must be enabled in your Stripe dashboard
 *   - Test mode recommended for testing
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

// Load price IDs from Terraform-generated config file
// Supports dev, stg, prd environments via NEXT_PUBLIC_ENV
const fs = require('fs');
const path = require('path');

function loadPriceIds() {
  const env = process.env.NEXT_PUBLIC_ENV || 'dev';
  const configPath = path.resolve(__dirname, '..', '..', 'config', 'stripe', `price-ids.${env}.json`);
  
  if (fs.existsSync(configPath)) {
    return require(configPath);
  }
  
  console.warn(`⚠️  Price IDs file not found at ${configPath}`);
  console.warn('   Falling back to hardcoded values. Run terraform apply to generate the file.');
  
  // Fallback to hardcoded values if file doesn't exist
  return {
    growth: {
      monthly_price_id: process.env.STRIPE_GROWTH_MONTHLY_PRICE_ID || 'price_xxx',
    },
  };
}

const priceIds = loadPriceIds();

async function createTestCheckout() {
  console.log('🧪 Creating test checkout session with tax calculation...\n');

  try {
    // Create a test customer
    const customer = await stripe.customers.create({
      email: 'test@example.com',
      name: 'Test Customer',
      address: {
        line1: 'Calle Mayor 1',
        city: 'Madrid',
        postal_code: '28013',
        country: 'ES', // Spain
      },
      metadata: {
        test: 'true',
      },
    });
    console.log('✅ Test customer created:', customer.id);

    // Create checkout session WITHOUT trial period
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price: priceIds.growth?.monthly || priceIds.growth?.monthly_price_id, // Growth plan monthly
          quantity: 1,
        },
      ],
      customer: customer.id,
      customer_email: 'test@example.com', // Pre-fill email
      success_url: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/home?success=true`,
      cancel_url: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/#pricing?canceled=true`,
      allow_promotion_codes: true,
      billing_address_collection: 'required',
      automatic_tax: {
        enabled: true, // Enable automatic tax calculation
      },
      customer_update: {
        address: 'auto',
        name: 'auto',
      },
      tax_id_collection: {
        enabled: true, // Allow VAT number entry
      },
      payment_method_collection: 'always', // Collect payment immediately
      subscription_data: {
        // NO trial_period_days - immediate payment required
        metadata: {
          test: 'true',
        },
      },
      consent_collection: {
        payment_method_reuse_agreement: {
          position: 'auto',
        },
      },
    });

    console.log('\n✅ Test checkout session created!');
    console.log('\n📋 Checkout Details:');
    console.log(`  Session ID: ${session.id}`);
    console.log(`  Customer: ${customer.id}`);
    console.log(`  Amount Subtotal: €${(session.amount_subtotal / 100).toFixed(2)}`);
    console.log(`  Amount Total: €${(session.amount_total / 100).toFixed(2)}`);
    console.log(`  Tax Calculation: ${session.automatic_tax?.status || 'N/A'}`);
    
    if (session.total_details?.amount_tax) {
      console.log(`  Tax Amount: €${(session.total_details.amount_tax / 100).toFixed(2)}`);
    }

    console.log('\n🔗 Test Checkout URL:');
    console.log(session.url);

    console.log('\n💳 Test Card Numbers:');
    console.log('  Success: 4242 4242 4242 4242');
    console.log('  3D Secure: 4000 0027 6000 3184');
    console.log('  Expiry: Any future date (e.g., 12/34)');
    console.log('  CVC: Any 3 digits (e.g., 123)');

    console.log('\n🇪🇸 Spanish Address (for testing):');
    console.log('  Address: Calle Mayor 1');
    console.log('  City: Madrid');
    console.log('  Postal Code: 28013');
    console.log('  Country: Spain');
    console.log('  Expected VAT: 21%');

    console.log('\n💼 Business Testing (VAT exempt):');
    console.log('  Use a valid Spanish VAT: ESB12345678 (test mode)');
    console.log('  Tax should be €0.00 with valid VAT');

    console.log('\n⚠️  Note: Open the URL in an incognito window to test');
    console.log('🧹 Clean up: Delete the test customer after testing');

    return {
      sessionUrl: session.url,
      customerId: customer.id,
      sessionId: session.id,
    };
  } catch (error) {
    console.error('❌ Error creating test checkout:', error.message);
    if (error.type === 'StripeAuthenticationError') {
      console.log('\n💡 Make sure your STRIPE_SECRET_KEY is valid.');
    }
    process.exit(1);
  }
}

// Run the test
createTestCheckout().catch(console.error);

