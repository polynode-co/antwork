#!/usr/bin/env node

/**
 * Master Stripe Setup Script
 * 
 * This script runs all Stripe setup scripts in the correct order:
 * 1. setup-stripe-products.js - Creates products and prices
 * 2. configure-customer-portal.js - Sets up customer portal
 * 3. setup-stripe-webhook.js - Creates webhook endpoint
 * 
 * Usage:
 *   node scripts/setup-stripe-all.js
 * 
 * Prerequisites:
 *   - STRIPE_SECRET_KEY must be set in your .env file
 *   - NEXT_PUBLIC_APP_NAME should be set for branding
 *   - NEXT_PUBLIC_APP_URL should be set for URLs
 *   - NEXT_PUBLIC_URL_RUN should be set for webhook URL
 * 
 * What it does:
 *   1. Creates Stripe products and pricing tiers
 *   2. Configures customer portal with your branding
 *   3. Sets up webhook endpoint for subscription events
 *   4. Provides a complete summary of all configuration
 * 
 * After running:
 *   - Update your .env file with any new configuration IDs
 *   - Update PRICING_TIERS in src/services/stripe-service.ts
 *   - Test the complete subscription flow
 */

const path = require('path');
// Load .env from project root regardless of current working directory
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
const { execSync } = require('child_process');

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function logStep(step, message) {
  log(`\n${colors.bright}${colors.blue}Step ${step}:${colors.reset} ${message}`);
  log(`${colors.cyan}${'='.repeat(50)}${colors.reset}`);
}

function logSuccess(message) {
  log(`${colors.green}✅ ${message}${colors.reset}`);
}

function logError(message) {
  log(`${colors.red}❌ ${message}${colors.reset}`);
}

function logWarning(message) {
  log(`${colors.yellow}⚠️  ${message}${colors.reset}`);
}

function logInfo(message) {
  log(`${colors.blue}ℹ️  ${message}${colors.reset}`);
}

async function checkPrerequisites() {
  logStep(1, 'Checking Prerequisites');
  
  const required = [
    'STRIPE_SECRET_KEY',
    'NEXT_PUBLIC_APP_NAME',
    'NEXT_PUBLIC_APP_URL'
  ];
  
  const missing = [];
  
  for (const envVar of required) {
    if (!process.env[envVar]) {
      missing.push(envVar);
    }
  }
  
  if (missing.length > 0) {
    logError('Missing required environment variables:');
    missing.forEach(envVar => {
      log(`  - ${envVar}`, 'red');
    });
    log('\nPlease set these in your .env file before running this script.', 'yellow');
    process.exit(1);
  }
  
  logSuccess('All required environment variables are set');
  logInfo(`App Name: ${process.env.NEXT_PUBLIC_APP_NAME}`);
  logInfo(`App URL: ${process.env.NEXT_PUBLIC_APP_URL}`);
  
  if (!process.env.NEXT_PUBLIC_URL_RUN) {
    logWarning('NEXT_PUBLIC_URL_RUN is not set - webhook setup will be skipped');
    logInfo('Set NEXT_PUBLIC_URL_RUN to your production URL to enable webhook setup');
  }
}

async function runScript(scriptName, description) {
  try {
    log(`\n${colors.bright}Running ${scriptName}...${colors.reset}`);
    log(`Description: ${description}`);
    
    const scriptPath = path.join(__dirname, scriptName);
    const output = execSync(`node "${scriptPath}"`, { 
      encoding: 'utf8',
      stdio: 'inherit'
    });
    
    logSuccess(`${scriptName} completed successfully`);
    return true;
  } catch (error) {
    logError(`${scriptName} failed: ${error.message}`);
    return false;
  }
}

async function setupProducts() {
  logStep(2, 'Setting up Stripe Products and Prices');
  
  const success = await runScript(
    'setup-stripe-products.js',
    'Creates Starter and Pro products with monthly/yearly pricing and 7-day trials'
  );
  
  if (!success) {
    logError('Product setup failed - stopping execution');
    process.exit(1);
  }
}

async function setupCustomerPortal() {
  logStep(3, 'Configuring Customer Portal');
  
  const success = await runScript(
    'configure-customer-portal.js',
    'Sets up customer portal with branding, subscription management, and billing features'
  );
  
  if (!success) {
    logWarning('Customer portal setup failed - continuing with webhook setup');
  }
}

async function setupWebhook() {
  if (!process.env.NEXT_PUBLIC_URL_RUN) {
    logWarning('Skipping webhook setup - NEXT_PUBLIC_URL_RUN not set');
    return;
  }
  
  logStep(4, 'Setting up Stripe Webhook');
  
  const success = await runScript(
    'setup-stripe-webhook.js',
    'Creates webhook endpoint for subscription events and payment processing'
  );
  
  if (!success) {
    logWarning('Webhook setup failed - you can run this manually later');
  }
}

function printSummary() {
  logStep(5, 'Setup Summary');
  
  logSuccess('Stripe setup completed!');
  
  log('\n📋 Next Steps:', 'bright');
  log('1. Check your .env file for any new configuration IDs that were generated');
  log('2. Update PRICING_TIERS in src/services/stripe-service.ts with the new price IDs');
  log('3. Restart your Next.js development server');
  log('4. Test the complete subscription flow:');
  log('   - Visit /pricing page');
  log('   - Click "Start Free Trial"');
  log('   - Complete checkout process');
  log('   - Verify subscription in Stripe Dashboard');
  
  log('\n🔧 Manual Steps (if needed):', 'bright');
  log('- If webhook setup failed, run: node scripts/setup-stripe-webhook.js');
  log('- If customer portal setup failed, run: node scripts/configure-customer-portal.js');
  log('- Test webhook events using Stripe CLI: stripe listen --forward-to localhost:3000/api/stripe/webhook');
  
  log('\n📚 Documentation:', 'bright');
  log('- Stripe Dashboard: https://dashboard.stripe.com');
  log('- Webhook Testing: https://stripe.com/docs/webhooks/test');
  log('- Customer Portal: https://stripe.com/docs/billing/subscriptions/customer-portal');
  
  log('\n🎉 Your Stripe integration is ready!', 'green');
}

async function main() {
  log(`${colors.bright}${colors.magenta}🚀 Stripe Master Setup Script${colors.reset}`);
  log(`${colors.cyan}This script will set up your complete Stripe integration${colors.reset}\n`);
  
  try {
    await checkPrerequisites();
    await setupProducts();
    await setupCustomerPortal();
    await setupWebhook();
    printSummary();
  } catch (error) {
    logError(`Setup failed: ${error.message}`);
    process.exit(1);
  }
}

// Run the main function
main().catch(error => {
  logError(`Unexpected error: ${error.message}`);
  process.exit(1);
});
