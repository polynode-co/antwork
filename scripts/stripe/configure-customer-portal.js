#!/usr/bin/env node

/**
 * Configure Stripe Customer Portal Settings
 * 
 * This script configures the Stripe customer portal with custom settings
 * including branding, features, and business information
 * 
 * Usage: node scripts/configure-customer-portal.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '..', '..', '.env') });

const fs = require('fs');
const path = require('path');
const Stripe = require('stripe');
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-07-30.basil',
});

async function configureCustomerPortal() {
  console.log('⚙️ Configuring Stripe Customer Portal settings...\n');

  try {
    // Configure the customer portal settings
    // Build products list dynamically if we have generated IDs; otherwise omit
    let productsConfig;
    try {
      const pricesPath = path.resolve(__dirname, 'stripe-price-ids.json');
      if (fs.existsSync(pricesPath)) {
        const priceIds = JSON.parse(fs.readFileSync(pricesPath, 'utf8'));
        // Include all 4 pricing tiers for allowed updates
        productsConfig = [
          priceIds.starter && priceIds.starter.product_id
            ? { product: priceIds.starter.product_id, prices: [priceIds.starter.monthly_price_id, priceIds.starter.yearly_price_id].filter(Boolean) }
            : null,
          priceIds.growth && priceIds.growth.product_id
            ? { product: priceIds.growth.product_id, prices: [priceIds.growth.monthly_price_id, priceIds.growth.yearly_price_id].filter(Boolean) }
            : null,
          priceIds.business && priceIds.business.product_id
            ? { product: priceIds.business.product_id, prices: [priceIds.business.monthly_price_id, priceIds.business.yearly_price_id].filter(Boolean) }
            : null,
          priceIds.agency && priceIds.agency.product_id
            ? { product: priceIds.agency.product_id, prices: [priceIds.agency.monthly_price_id, priceIds.agency.yearly_price_id].filter(Boolean) }
            : null,
        ].filter(Boolean);
        if (productsConfig.length === 0) productsConfig = undefined;
      }
    } catch {}

    const portalConfiguration = await stripe.billingPortal.configurations.create({
      business_profile: {
        headline: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} - SaaS Platform`,
        privacy_policy_url: `${process.env.NEXT_PUBLIC_APP_URL}/privacy`,
        terms_of_service_url: `${process.env.NEXT_PUBLIC_APP_URL}/terms`,
      },
      features: {
        payment_method_update: {
          enabled: true,
        },
        subscription_cancel: {
          enabled: true,
          mode: 'at_period_end',
        },
        subscription_pause: {
          enabled: false, // Disable pause for SaaS subscriptions
        },
        subscription_update: {
          enabled: true,
          default_allowed_updates: ['price', 'promotion_code'],
          proration_behavior: 'create_prorations',
          // Only include products if we discovered them; otherwise omit to avoid errors
          ...(productsConfig ? { products: productsConfig } : {}),
        },
        invoice_history: {
          enabled: true,
        },
      },
      default_return_url: `${process.env.NEXT_PUBLIC_APP_URL}/billing`,
    });

    console.log('✅ Customer portal configuration created successfully!');
    console.log('🔍 Configuration ID:', portalConfiguration.id);
    console.log('🔍 Features enabled:');
    console.log('  - Payment method update: ✅');
    console.log('  - Subscription cancellation: ✅ (at period end)');
    console.log('  - Subscription updates: ✅ (price, promotion code)');
    console.log('  - Invoice history: ✅');
    console.log('  - Subscription pause: ❌ (disabled for SaaS)');
    
    console.log('\n📋 Business profile:');
    console.log('  - Headline:', portalConfiguration.business_profile.headline);
    console.log('  - Privacy policy:', portalConfiguration.business_profile.privacy_policy_url);
    console.log('  - Terms of service:', portalConfiguration.business_profile.terms_of_service_url);
    console.log('  - Default return URL:', portalConfiguration.default_return_url);

    // Save the configuration ID to environment or config file
    console.log('\n💾 Save this configuration ID to your .env file:');
    console.log(`STRIPE_CUSTOMER_PORTAL_CONFIGURATION_ID=${portalConfiguration.id}`);
    console.log('\n📝 Add this line to your .env file:');
    console.log(`STRIPE_CUSTOMER_PORTAL_CONFIGURATION_ID=${portalConfiguration.id}`);

    return portalConfiguration.id;

  } catch (error) {
    console.error('❌ Error configuring customer portal:', error);
    
    if (error.code === 'resource_already_exists') {
      console.log('\n💡 Configuration already exists. You can update it using:');
      console.log('   stripe.billingPortal.configurations.update()');
    }
    
    throw error;
  }
}

// Function to update existing configuration
async function updateCustomerPortal(configurationId) {
  console.log('🔄 Updating existing customer portal configuration...\n');

  try {
    // Build products list dynamically; skip if unknown
    let productsConfig;
    try {
      const pricesPath = path.resolve(__dirname, 'stripe-price-ids.json');
      if (fs.existsSync(pricesPath)) {
        const priceIds = JSON.parse(fs.readFileSync(pricesPath, 'utf8'));
        // Include all 4 pricing tiers for allowed updates
        productsConfig = [
          priceIds.starter && priceIds.starter.product_id
            ? { product: priceIds.starter.product_id, prices: [priceIds.starter.monthly_price_id, priceIds.starter.yearly_price_id].filter(Boolean) }
            : null,
          priceIds.growth && priceIds.growth.product_id
            ? { product: priceIds.growth.product_id, prices: [priceIds.growth.monthly_price_id, priceIds.growth.yearly_price_id].filter(Boolean) }
            : null,
          priceIds.business && priceIds.business.product_id
            ? { product: priceIds.business.product_id, prices: [priceIds.business.monthly_price_id, priceIds.business.yearly_price_id].filter(Boolean) }
            : null,
          priceIds.agency && priceIds.agency.product_id
            ? { product: priceIds.agency.product_id, prices: [priceIds.agency.monthly_price_id, priceIds.agency.yearly_price_id].filter(Boolean) }
            : null,
        ].filter(Boolean);
        if (productsConfig.length === 0) productsConfig = undefined;
      }
    } catch {}

    const updatePayload = {
      business_profile: {
        headline: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} - SaaS Platform`,
        privacy_policy_url: `${process.env.NEXT_PUBLIC_APP_URL}/privacy`,
        terms_of_service_url: `${process.env.NEXT_PUBLIC_APP_URL}/terms`,
      },
      features: {
        payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: 'at_period_end' },
        subscription_pause: { enabled: false },
        subscription_update: {
          enabled: true,
          default_allowed_updates: ['price', 'promotion_code'],
          proration_behavior: 'create_prorations',
          ...(productsConfig ? { products: productsConfig } : {}),
        },
        invoice_history: { enabled: true },
      },
      default_return_url: `${process.env.NEXT_PUBLIC_APP_URL}/billing`,
    };

    const updatedConfiguration = await stripe.billingPortal.configurations.update(configurationId, updatePayload);

    console.log('✅ Customer portal configuration updated successfully!');
    console.log('🔍 Configuration ID:', updatedConfiguration.id);
    
    return updatedConfiguration.id;

  } catch (error) {
    console.error('❌ Error updating customer portal:', error);
    throw error;
  }
}

// Helper: check if a configuration exists; returns true/false
async function configurationExists(configurationId) {
  try {
    const cfg = await stripe.billingPortal.configurations.retrieve(configurationId);
    return !!cfg?.id;
  } catch (err) {
    if (err?.code === 'resource_missing') return false;
    throw err;
  }
}

// Main execution
async function main() {
  const configurationId = process.env.STRIPE_CUSTOMER_PORTAL_CONFIGURATION_ID;
  
  if (configurationId) {
    const exists = await configurationExists(configurationId);
    if (exists) {
      console.log('🔍 Found existing configuration ID, updating...');
      await updateCustomerPortal(configurationId);
    } else {
      console.log(`⚠️  Provided configuration ID ${configurationId} not found. Creating a new configuration instead...`);
      await configureCustomerPortal();
    }
  } else {
    console.log('🔍 No existing configuration ID, creating new...');
    await configureCustomerPortal();
  }
}

main().catch(console.error);
