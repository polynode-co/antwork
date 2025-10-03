#!/usr/bin/env node

/**
 * Setup Verification Script
 * 
 * Verifies that all environment variables and dependencies are correctly configured
 * Run this before starting development to catch configuration issues early
 * 
 * Usage: node scripts/verify-setup.js
 */

require('dotenv').config({ path: './.env' });

console.log('🔍 Verifying Launchpad Setup...\n');

let hasErrors = false;
let hasWarnings = false;

// Check Node version
console.log('📦 Checking Node.js version...');
const nodeVersion = process.version;
const majorVersion = parseInt(nodeVersion.slice(1).split('.')[0]);
if (majorVersion >= 18) {
  console.log(`✅ Node.js ${nodeVersion} (meets minimum requirement: 18.x)\n`);
} else {
  console.log(`❌ Node.js ${nodeVersion} (requires 18.x or higher)\n`);
  hasErrors = true;
}

// Check required environment variables
console.log('🔐 Checking environment variables...');

const requiredEnvVars = {
  'STRIPE_SECRET_KEY': 'Stripe secret key',
  'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY': 'Stripe publishable key',
  'STRIPE_WEBHOOK_SECRET': 'Stripe webhook secret',
  'NEXT_PUBLIC_APP_URL': 'Application URL',
  'NEXT_PUBLIC_ENV': 'Environment (dev/prd)',
};

const optionalEnvVars = {
  'NEXT_PUBLIC_FIREBASE_API_KEY': 'Firebase API key',
  'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN': 'Firebase auth domain',
  'NEXT_PUBLIC_FIREBASE_PROJECT_ID': 'Firebase project ID',
};

// Check required variables
Object.entries(requiredEnvVars).forEach(([key, description]) => {
  if (process.env[key]) {
    if (process.env[key].includes('your_') || process.env[key].includes('here')) {
      console.log(`⚠️  ${key}: Set but appears to be placeholder value`);
      hasWarnings = true;
    } else {
      console.log(`✅ ${key}: Set`);
    }
  } else {
    console.log(`❌ ${key}: Missing (${description})`);
    hasErrors = true;
  }
});

// Check optional variables
console.log('\n📋 Optional environment variables:');
Object.entries(optionalEnvVars).forEach(([key, description]) => {
  if (process.env[key]) {
    console.log(`✅ ${key}: Set`);
  } else {
    console.log(`⚠️  ${key}: Not set (${description})`);
    hasWarnings = true;
  }
});

// Check Stripe CLI
console.log('\n🔧 Checking CLI tools...');
const { execSync } = require('child_process');

try {
  execSync('stripe --version', { stdio: 'pipe' });
  console.log('✅ Stripe CLI: Installed');
} catch (error) {
  console.log('⚠️  Stripe CLI: Not installed (needed for local webhook testing)');
  console.log('   Install: https://stripe.com/docs/stripe-cli');
  hasWarnings = true;
}

// Check if running on correct port
console.log('\n🌐 Checking configuration...');
const appUrl = process.env.NEXT_PUBLIC_APP_URL || '';
if (appUrl.includes('localhost:3000') || appUrl.includes('127.0.0.1:3000')) {
  console.log('✅ App URL configured for local development');
} else if (appUrl.includes('localhost') || appUrl.includes('127.0.0.1')) {
  console.log('⚠️  App URL uses non-standard port:', appUrl);
  console.log('   Make sure your dev server runs on this port');
  hasWarnings = true;
} else {
  console.log('✅ App URL configured for production:', appUrl);
}

// Check if stripe-price-ids.json exists
const fs = require('fs');
const priceIdsPath = './stripe-price-ids.json';
console.log('\n💰 Checking Stripe setup...');
if (fs.existsSync(priceIdsPath)) {
  console.log('✅ stripe-price-ids.json exists');
  try {
    const priceData = JSON.parse(fs.readFileSync(priceIdsPath, 'utf-8'));
    if (priceData.starter && priceData.pro) {
      console.log('✅ Price IDs configured for Starter and Pro tiers');
    } else {
      console.log('⚠️  Price IDs file exists but may be incomplete');
      hasWarnings = true;
    }
  } catch (error) {
    console.log('⚠️  Could not parse stripe-price-ids.json');
    hasWarnings = true;
  }
} else {
  console.log('⚠️  stripe-price-ids.json not found');
  console.log('   Run: node scripts/setup-stripe-products.js');
  hasWarnings = true;
}

// Final summary
console.log('\n' + '='.repeat(50));
if (hasErrors) {
  console.log('❌ Setup verification FAILED');
  console.log('\nPlease fix the errors above before continuing.');
  console.log('Refer to the README.md for setup instructions.\n');
  process.exit(1);
} else if (hasWarnings) {
  console.log('⚠️  Setup verification completed with warnings');
  console.log('\nYou can proceed, but some features may not work correctly.');
  console.log('Consider addressing the warnings above.\n');
  process.exit(0);
} else {
  console.log('✅ Setup verification PASSED');
  console.log('\n🚀 You\'re ready to start developing!');
  console.log('\nNext steps:');
  console.log('1. Start the dev server: npm run dev');
  console.log('2. Start Stripe webhooks: stripe listen --forward-to localhost:3000/api/stripe/webhook');
  console.log('3. Open http://localhost:3000 in your browser\n');
  process.exit(0);
}

