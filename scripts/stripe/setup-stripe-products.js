#!/usr/bin/env node

/**
 * Stripe Products and Prices Setup Script
 * 
 * This script programmatically creates your subscription products and pricing tiers in Stripe.
 * It's designed to be run once when setting up pricing for Antwork.io.
 * 
 * Usage:
 *   node scripts/stripe/setup-stripe-products.js
 * 
 * Prerequisites:
 *   - STRIPE_SECRET_KEY must be set in your .env file
 *   - You should have a Stripe account (test or live mode)
 * 
 * What it does:
 *   1. Creates "Starter", "Growth", "Business", and "Agency" products in your Stripe account
 *   2. Creates monthly and yearly price points for each product (EUR currency)
 *   3. Configures 7-day free trials on all subscriptions
 *   4. Applies 20% discount on yearly plans
 *   5. Outputs the price IDs that need to be added to your code
 *   6. Generates a stripe-price-ids.json file for reference
 * 
 * Pricing:
 *   - Starter: €19/month or €182.40/year (5 social accounts, 1 workspace, 50 posts)
 *   - Growth: €29/month or €278.40/year (15 social accounts, 5 workspaces, 300 posts)
 *   - Business: €89/month or €854.40/year (100 social accounts, 50 workspaces, unlimited posts)
 *   - Agency: €249/month or €2390.40/year (500 social accounts, 100 workspaces, unlimited posts)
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
      description: 'Best for solo creators building their online presence - 5 social accounts, 1 workspace, 50 scheduled posts',
      metadata: {
        plan_id: 'starter',
        features: '5 social accounts, 1 workspace, 50 scheduled posts, AntworkAI'
      }
    });
    console.log('✅ Starter product created:', starterProduct.id);

    // Starter Monthly Price
    console.log('💰 Creating Starter Monthly price...');
    const starterMonthly = await stripe.prices.create({
      product: starterProduct.id,
      unit_amount: 1900, // €19.00
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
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

    // Starter Yearly Price (20% discount)
    console.log('💰 Creating Starter Yearly price...');
    const starterYearly = await stripe.prices.create({
      product: starterProduct.id,
      unit_amount: 18240, // €182.40 (saves 20% compared to monthly)
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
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

    // Product 2: Growth Plan
    console.log('\n📦 Creating Growth product...');
    const growthProduct = await stripe.products.create({
      name: 'Growth Plan',
      description: 'Perfect for startups and small brands scaling their reach - 15 social accounts, 5 workspaces, 300 scheduled posts',
      metadata: {
        plan_id: 'growth',
        features: '15 social accounts, 5 workspaces, 300 scheduled posts, AntworkAI'
      }
    });
    console.log('✅ Growth product created:', growthProduct.id);

    // Growth Monthly Price
    console.log('💰 Creating Growth Monthly price...');
    const growthMonthly = await stripe.prices.create({
      product: growthProduct.id,
      unit_amount: 2900, // €29.00
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
      recurring: {
        interval: 'month',
        trial_period_days: 7
      },
      nickname: 'Growth Monthly',
      metadata: {
        plan_id: 'growth',
        billing_cycle: 'monthly'
      }
    });
    console.log('✅ Growth Monthly price created:', growthMonthly.id);

    // Growth Yearly Price (20% discount)
    console.log('💰 Creating Growth Yearly price...');
    const growthYearly = await stripe.prices.create({
      product: growthProduct.id,
      unit_amount: 27840, // €278.40 (saves 20% compared to monthly)
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
      recurring: {
        interval: 'year',
        trial_period_days: 7
      },
      nickname: 'Growth Yearly',
      metadata: {
        plan_id: 'growth',
        billing_cycle: 'yearly',
        savings: '20%'
      }
    });
    console.log('✅ Growth Yearly price created:', growthYearly.id);

    // Product 3: Business Plan
    console.log('\n📦 Creating Business product...');
    const businessProduct = await stripe.products.create({
      name: 'Business Plan',
      description: 'Best for businesses and organizations - 100 social accounts, 50 workspaces, unlimited scheduled posts',
      metadata: {
        plan_id: 'business',
        features: '100 social accounts, 50 workspaces, Unlimited scheduled posts, Priority support'
      }
    });
    console.log('✅ Business product created:', businessProduct.id);

    // Business Monthly Price
    console.log('💰 Creating Business Monthly price...');
    const businessMonthly = await stripe.prices.create({
      product: businessProduct.id,
      unit_amount: 8900, // €89.00
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
      recurring: {
        interval: 'month',
        trial_period_days: 7
      },
      nickname: 'Business Monthly',
      metadata: {
        plan_id: 'business',
        billing_cycle: 'monthly'
      }
    });
    console.log('✅ Business Monthly price created:', businessMonthly.id);

    // Business Yearly Price (20% discount)
    console.log('💰 Creating Business Yearly price...');
    const businessYearly = await stripe.prices.create({
      product: businessProduct.id,
      unit_amount: 85440, // €854.40 (saves 20% compared to monthly)
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
      recurring: {
        interval: 'year',
        trial_period_days: 7
      },
      nickname: 'Business Yearly',
      metadata: {
        plan_id: 'business',
        billing_cycle: 'yearly',
        savings: '20%'
      }
    });
    console.log('✅ Business Yearly price created:', businessYearly.id);

    // Product 4: Agency Plan
    console.log('\n📦 Creating Agency product...');
    const agencyProduct = await stripe.products.create({
      name: 'Agency Plan',
      description: 'Best for agencies with multiple clients - 500 social accounts, 100 workspaces, unlimited scheduled posts',
      metadata: {
        plan_id: 'agency',
        features: '500 social accounts, 100 workspaces, Unlimited scheduled posts, Priority support'
      }
    });
    console.log('✅ Agency product created:', agencyProduct.id);

    // Agency Monthly Price
    console.log('💰 Creating Agency Monthly price...');
    const agencyMonthly = await stripe.prices.create({
      product: agencyProduct.id,
      unit_amount: 24900, // €249.00
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
      recurring: {
        interval: 'month',
        trial_period_days: 7
      },
      nickname: 'Agency Monthly',
      metadata: {
        plan_id: 'agency',
        billing_cycle: 'monthly'
      }
    });
    console.log('✅ Agency Monthly price created:', agencyMonthly.id);

    // Agency Yearly Price (20% discount)
    console.log('💰 Creating Agency Yearly price...');
    const agencyYearly = await stripe.prices.create({
      product: agencyProduct.id,
      unit_amount: 239040, // €2390.40 (saves 20% compared to monthly)
      currency: 'eur',
      tax_behavior: 'exclusive', // Exclude tax from price
      recurring: {
        interval: 'year',
        trial_period_days: 7
      },
      nickname: 'Agency Yearly',
      metadata: {
        plan_id: 'agency',
        billing_cycle: 'yearly',
        savings: '20%'
      }
    });
    console.log('✅ Agency Yearly price created:', agencyYearly.id);

    // Print summary
    console.log('\n✨ Setup complete! Here are your price IDs:\n');
    console.log('Add these to your src/services/stripe-service.ts file:\n');
    console.log('PRICING_TIERS = [');
    console.log('  {');
    console.log('    id: \'starter\',');
    console.log('    name: \'Starter\',');
    console.log('    price: { monthly: 19, yearly: 182.40 },');
    console.log('    stripePriceId: {');
    console.log(`      monthly: '${starterMonthly.id}',`);
    console.log(`      yearly: '${starterYearly.id}',`);
    console.log('    },');
    console.log('  },');
    console.log('  {');
    console.log('    id: \'growth\',');
    console.log('    name: \'Growth\',');
    console.log('    price: { monthly: 29, yearly: 278.40 },');
    console.log('    stripePriceId: {');
    console.log(`      monthly: '${growthMonthly.id}',`);
    console.log(`      yearly: '${growthYearly.id}',`);
    console.log('    },');
    console.log('  },');
    console.log('  {');
    console.log('    id: \'business\',');
    console.log('    name: \'Business\',');
    console.log('    price: { monthly: 89, yearly: 854.40 },');
    console.log('    stripePriceId: {');
    console.log(`      monthly: '${businessMonthly.id}',`);
    console.log(`      yearly: '${businessYearly.id}',`);
    console.log('    },');
    console.log('  },');
    console.log('  {');
    console.log('    id: \'agency\',');
    console.log('    name: \'Agency\',');
    console.log('    price: { monthly: 249, yearly: 2390.40 },');
    console.log('    stripePriceId: {');
    console.log(`      monthly: '${agencyMonthly.id}',`);
    console.log(`      yearly: '${agencyYearly.id}',`);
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
      growth: {
        product_id: growthProduct.id,
        monthly_price_id: growthMonthly.id,
        yearly_price_id: growthYearly.id,
      },
      business: {
        product_id: businessProduct.id,
        monthly_price_id: businessMonthly.id,
        yearly_price_id: businessYearly.id,
      },
      agency: {
        product_id: agencyProduct.id,
        monthly_price_id: agencyMonthly.id,
        yearly_price_id: agencyYearly.id,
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

    console.log('🎉 All 4 plans (Starter, Growth, Business, Agency) created successfully!');
    console.log('\n📋 Next steps:');
    console.log('1. Update the PRICING_TIERS in src/services/stripe-service.ts with the price IDs above');
    console.log('2. Add the environment variable STRIPE_SECRET_KEY to your .env file if not already present');
    console.log('3. Restart your Next.js development server');
    console.log('4. Test the checkout flow\n');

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

