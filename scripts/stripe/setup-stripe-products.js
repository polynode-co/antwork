#!/usr/bin/env node

/**
 * Stripe Products and Prices Setup Script
 * 
 * This script programmatically creates your subscription products and pricing tiers in Stripe.
 * It's designed to be run once when setting up a new SaaS project from this template.
 * 
 * Usage:
 *   node scripts/setup-stripe-products.js
 * 
 * Prerequisites:
 *   - STRIPE_SECRET_KEY must be set in your .env file
 *   - You should have a Stripe account (test or live mode)
 * 
 * What it does:
 *   1. Creates "Starter" and "Pro" products in your Stripe account
 *   2. Creates monthly and yearly price points for each product
 *   3. Configures 7-day free trials on all subscriptions
 *   4. Outputs the price IDs that need to be added to your code
 *   5. Generates a stripe-price-ids.json file for reference
 * 
 * Customization:
 *   - Modify product names, descriptions, and features below
 *   - Change pricing amounts (in cents: 1900 = $19.00)
 *   - Add or remove tiers as needed
 *   - Adjust trial periods or billing intervals
 * 
 * After running:
 *   - Update PRICING_TIERS in src/services/stripe-service.ts with the new price IDs
 *   - Restart your development server
 *   - Test the checkout flow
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

async function setupProducts() {
  console.log('🚀 Setting up Stripe products and prices...\n');

  try {
    // Product 1: Starter Plan
    console.log('📦 Creating Starter product...');
    const starterProduct = await stripe.products.create({
      name: 'Starter Plan',
      description: 'Perfect for growing businesses - includes 3 workspaces, AI-powered tools, and automation',
      metadata: {
        plan_id: 'starter',
        features: '3 workspaces, AI tools, Automation, Basic analytics'
      }
    });
    console.log('✅ Starter product created:', starterProduct.id);

    // Starter Monthly Price
    console.log('💰 Creating Starter Monthly price...');
    const starterMonthly = await stripe.prices.create({
      product: starterProduct.id,
      unit_amount: 1900, // $19.00
      currency: 'usd',
      recurring: {
        interval: 'month',
        trial_period_days: 7
      },
      nickname: 'Starter Monthly',
      metadata: {
        plan_id: 'starter',
        billing_cycle: 'monthly'
      }
    });
    console.log('✅ Starter Monthly price created:', starterMonthly.id);

    // Starter Yearly Price (20% discount: $228/year instead of $228)
    console.log('💰 Creating Starter Yearly price...');
    const starterYearly = await stripe.prices.create({
      product: starterProduct.id,
      unit_amount: 22800, // $228.00 (saves 20% compared to monthly)
      currency: 'usd',
      recurring: {
        interval: 'year',
        trial_period_days: 7
      },
      nickname: 'Starter Yearly',
      metadata: {
        plan_id: 'starter',
        billing_cycle: 'yearly',
        savings: '20%'
      }
    });
    console.log('✅ Starter Yearly price created:', starterYearly.id);

    // Product 2: Pro Plan
    console.log('\n📦 Creating Pro product...');
    const proProduct = await stripe.products.create({
      name: 'Pro Plan',
      description: 'Ideal for enterprises and teams - unlimited workspaces, advanced AI, team collaboration',
      metadata: {
        plan_id: 'pro',
        features: 'Unlimited workspaces, Advanced AI, Team collaboration, Priority support'
      }
    });
    console.log('✅ Pro product created:', proProduct.id);

    // Pro Monthly Price
    console.log('💰 Creating Pro Monthly price...');
    const proMonthly = await stripe.prices.create({
      product: proProduct.id,
      unit_amount: 3800, // $38.00
      currency: 'usd',
      recurring: {
        interval: 'month',
        trial_period_days: 7
      },
      nickname: 'Pro Monthly',
      metadata: {
        plan_id: 'pro',
        billing_cycle: 'monthly'
      }
    });
    console.log('✅ Pro Monthly price created:', proMonthly.id);

    // Pro Yearly Price (20% discount: $456/year instead of $456)
    console.log('💰 Creating Pro Yearly price...');
    const proYearly = await stripe.prices.create({
      product: proProduct.id,
      unit_amount: 45600, // $456.00 (saves 20% compared to monthly)
      currency: 'usd',
      recurring: {
        interval: 'year',
        trial_period_days: 7
      },
      nickname: 'Pro Yearly',
      metadata: {
        plan_id: 'pro',
        billing_cycle: 'yearly',
        savings: '20%'
      }
    });
    console.log('✅ Pro Yearly price created:', proYearly.id);

    // Print summary
    console.log('\n✨ Setup complete! Here are your price IDs:\n');
    console.log('Add these to your src/services/stripe-service.ts file:\n');
    console.log('PRICING_TIERS = [');
    console.log('  {');
    console.log('    id: \'starter\',');
    console.log('    name: \'Starter\',');
    console.log('    price: { monthly: 19, yearly: 228 },');
    console.log('    stripePriceId: {');
    console.log(`      monthly: '${starterMonthly.id}',`);
    console.log(`      yearly: '${starterYearly.id}',`);
    console.log('    },');
    console.log('  },');
    console.log('  {');
    console.log('    id: \'pro\',');
    console.log('    name: \'Pro\',');
    console.log('    price: { monthly: 38, yearly: 456 },');
    console.log('    stripePriceId: {');
    console.log(`      monthly: '${proMonthly.id}',`);
    console.log(`      yearly: '${proYearly.id}',`);
    console.log('    },');
    console.log('  },');
    console.log('];\n');

    // Also create a JSON file for easy reference
    const priceConfig = {
      starter: {
        product_id: starterProduct.id,
        monthly_price_id: starterMonthly.id,
        yearly_price_id: starterYearly.id,
      },
      pro: {
        product_id: proProduct.id,
        monthly_price_id: proMonthly.id,
        yearly_price_id: proYearly.id,
      }
    };

    const fs = require('fs');
    const path = require('path');
    const outputPath = path.resolve(__dirname, 'stripe-price-ids.json');
    fs.writeFileSync(
      outputPath,
      JSON.stringify(priceConfig, null, 2)
    );
    console.log('📝 Price IDs saved to scripts/stripe/stripe-price-ids.json\n');

    console.log('🎉 All products and prices created successfully!');
    console.log('\n📋 Next steps:');
    console.log('1. Update the PRICING_TIERS in src/services/stripe-service.ts with the price IDs above');
    console.log('2. Restart your Next.js development server');
    console.log('3. Test the checkout flow\n');

  } catch (error) {
    console.error('❌ Error setting up products:', error.message);
    if (error.type === 'StripeAuthenticationError') {
      console.log('\n💡 Make sure your STRIPE_SECRET_KEY is valid.');
    }
    process.exit(1);
  }
}

// Run the setup
setupProducts();

