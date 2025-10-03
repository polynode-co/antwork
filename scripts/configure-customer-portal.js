#!/usr/bin/env node

/**
 * Configure Stripe Customer Portal Settings
 * 
 * This script configures the Stripe customer portal with custom settings
 * including branding, features, and business information
 * 
 * Usage: node scripts/configure-customer-portal.js
 */

require('dotenv').config({ path: './.env' });

const Stripe = require('stripe');
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-07-30.basil',
});

async function configureCustomerPortal() {
  console.log('⚙️ Configuring Stripe Customer Portal settings...\n');

  try {
    // Configure the customer portal settings
    const portalConfiguration = await stripe.billingPortal.configurations.create({
      business_profile: {
        headline: `${process.env.NEXT_PUBLIC_APP_NAME || 'Your SaaS Name'} - SaaS Platform`,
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
          products: [
            {
              product: 'prod_TARJvuh0DInVrJ', // Starter product
              prices: ['price_1SE6QWBpr65SSTMTUkpBUCLH', 'price_1SE6QXBpr65SSTMTRYJsbK6H']
            },
            {
              product: 'prod_TARJKZlL9s8HZQ', // Pro product
              prices: ['price_1SE6QXBpr65SSTMTronIslk3', 'price_1SE6QYBpr65SSTMTdGOYZ4FR']
            }
          ],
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
    const updatedConfiguration = await stripe.billingPortal.configurations.update(configurationId, {
      business_profile: {
        headline: `${process.env.NEXT_PUBLIC_APP_NAME || 'Your SaaS Name'} - SaaS Platform`,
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
          enabled: false,
        },
        subscription_update: {
          enabled: true,
          default_allowed_updates: ['price', 'promotion_code'],
          proration_behavior: 'create_prorations',
          products: [
            {
              product: 'prod_TARJvuh0DInVrJ', // Starter product
              prices: ['price_1SE6QWBpr65SSTMTUkpBUCLH', 'price_1SE6QXBpr65SSTMTRYJsbK6H']
            },
            {
              product: 'prod_TARJKZlL9s8HZQ', // Pro product
              prices: ['price_1SE6QXBpr65SSTMTronIslk3', 'price_1SE6QYBpr65SSTMTdGOYZ4FR']
            }
          ],
        },
        invoice_history: {
          enabled: true,
        },
      },
      default_return_url: `${process.env.NEXT_PUBLIC_APP_URL}/billing`,
    });

    console.log('✅ Customer portal configuration updated successfully!');
    console.log('🔍 Configuration ID:', updatedConfiguration.id);
    
    return updatedConfiguration.id;

  } catch (error) {
    console.error('❌ Error updating customer portal:', error);
    throw error;
  }
}

// Main execution
async function main() {
  const configurationId = process.env.STRIPE_CUSTOMER_PORTAL_CONFIGURATION_ID;
  
  if (configurationId) {
    console.log('🔍 Found existing configuration ID, updating...');
    await updateCustomerPortal(configurationId);
  } else {
    console.log('🔍 No existing configuration ID, creating new...');
    await configureCustomerPortal();
  }
}

main().catch(console.error);
