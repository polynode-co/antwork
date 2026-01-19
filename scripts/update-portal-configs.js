#!/usr/bin/env node

/**
 * Update Stripe Customer Portal Configurations with trial_update_behavior
 * 
 * This script updates existing portal configurations to add the new
 * trial_update_behavior parameter which is not yet supported in Terraform.
 * 
 * Run: node scripts/update-portal-configs.js
 */

// Load environment variables from .env file
require('dotenv').config();

const fs = require('fs');
const path = require('path');

// Determine environment from command line or default to dev
const env = process.argv[2] || 'dev';

console.log(`\n🔧 Updating Stripe Portal Configurations for ${env} environment...\n`);

// Load portal config ID
const configPath = path.join(__dirname, `../config/stripe/portal-config-ids.${env}.json`);
if (!fs.existsSync(configPath)) {
  console.error(`❌ Error: Config file not found: ${configPath}`);
  console.error('   Make sure Terraform has been applied first to create portal config.');
  process.exit(1);
}

const portalConfigs = JSON.parse(fs.readFileSync(configPath, 'utf8'));
console.log('📋 Loaded portal configuration ID:');
console.log(`   Main: ${portalConfigs.main}\n`);

// Load price IDs to get product information
const priceIdsPath = path.join(__dirname, `../config/stripe/price-ids.${env}.json`);
if (!fs.existsSync(priceIdsPath)) {
  console.error(`❌ Error: Price IDs file not found: ${priceIdsPath}`);
  console.error('   Make sure Terraform has been applied first.');
  process.exit(1);
}

const priceIds = JSON.parse(fs.readFileSync(priceIdsPath, 'utf8'));
console.log('📋 Loaded price IDs for products:');
console.log(`   ${Object.keys(priceIds).join(', ')}\n`);

// Check for Stripe API key
if (!process.env.STRIPE_SECRET_KEY) {
  console.error('❌ Error: STRIPE_SECRET_KEY environment variable not set');
  console.error('   Set it with: export STRIPE_SECRET_KEY=sk_test_...');
  process.exit(1);
}

const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-09-30.clover', // Use the API version that supports trial_update_behavior
});

async function updatePortalConfig(configId, configName, trialBehavior, priceIds) {
  try {
    console.log(`\n🔄 Updating ${configName} portal configuration...`);
    
    // First, retrieve the current configuration
    const currentConfig = await stripe.billingPortal.configurations.retrieve(configId);
    const subUpdate = currentConfig.features.subscription_update;
    
    console.log(`   Current proration_behavior: ${subUpdate.proration_behavior}`);
    console.log(`   Found ${subUpdate.products?.length || 0} products in current config`);
    
    // Build the products array from price IDs (excluding aiCredits)
    const products = [];
    const subscriptionPlans = ['starter', 'growth', 'business', 'agency'];
    
    subscriptionPlans.forEach(planName => {
      if (priceIds[planName]) {
        products.push({
          product: priceIds[planName].productId,
          prices: [priceIds[planName].monthly, priceIds[planName].yearly],
        });
      }
    });
    
    console.log(`   Using ${products.length} products from price configuration`);
    
    // Build the update payload
    const updatePayload = {
      features: {
        subscription_update: {
          enabled: true,
          default_allowed_updates: subUpdate.default_allowed_updates,
          proration_behavior: subUpdate.proration_behavior,
          trial_update_behavior: trialBehavior, // NEW PARAMETER
          products: products, // Required even for updates
        },
      },
    };
    
    // Update with trial_update_behavior
    const updatedConfig = await stripe.billingPortal.configurations.update(configId, updatePayload);
    
    console.log(`✅ Successfully updated ${configName} portal configuration`);
    console.log(`   trial_update_behavior: ${updatedConfig.features.subscription_update.trial_update_behavior}`);
    console.log(`   Configuration ID: ${updatedConfig.id}`);
    
    return updatedConfig;
  } catch (error) {
    console.error(`❌ Error updating ${configName} configuration:`, error.message);
    if (error.code === 'parameter_unknown') {
      console.error('\n⚠️  Your Stripe API version might not support trial_update_behavior yet.');
      console.error('   Make sure you\'re using API version 2025-09-30.clover or later.');
    }
    console.error('\nFull error:', error);
    throw error;
  }
}

async function main() {
  try {
    // Update main portal with trial_update_behavior
    await updatePortalConfig(
      portalConfigs.main,
      'Main',
      'continue_trial',
      priceIds
    );
    
    console.log('\n✅ Portal configuration updated successfully!');
    console.log('\n📝 Summary:');
    console.log('   - Users can switch plans without ending trial');
    console.log('   - Upgrades are prorated immediately (always_invoice)');
    console.log('   - Trial users keep their trial period when switching plans');
    console.log('\n🎉 Configuration complete!\n');
    
  } catch (error) {
    console.error('\n❌ Failed to update portal configuration');
    process.exit(1);
  }
}

main();
