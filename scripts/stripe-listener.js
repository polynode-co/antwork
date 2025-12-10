#!/usr/bin/env node

/**
 * Stripe CLI Listener Wrapper
 * 
 * Runs `stripe listen` and extracts the webhook signing secret from output.
 * The secret is displayed prominently for easy copying to .env.local
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const WEBHOOK_ENDPOINT = 'localhost:3000/api/stripe/webhook';
const SECRET_FILE = path.resolve(__dirname, '..', '.stripe-webhook-secret');

// Pattern to match webhook secret in Stripe CLI output
// Example: "> Ready! Your webhook signing secret is whsec_xxxxx (^C to quit)"
// Also matches: "whsec_xxxxx" on its own line (when using --print-secret or direct output)
const SECRET_PATTERN = /(?:webhook signing secret is |^|\s)(whsec_[a-zA-Z0-9_]+)/i;

function extractSecretFromLine(line) {
  const match = line.match(SECRET_PATTERN);
  if (match && match[1]) {
    return match[1];
  }
  return null;
}

function writeSecretToFile(secret) {
  try {
    fs.writeFileSync(SECRET_FILE, secret, 'utf8');
    console.log(`\n💾 Webhook secret saved to: ${SECRET_FILE}`);
    console.log(`   (This file is gitignored for security)\n`);
  } catch (error) {
    // Non-critical, just warn
    console.warn(`⚠️  Could not write secret to file: ${error.message}`);
  }
}

function displaySecretInfo(secret) {
  const PURPLE = '\x1b[35m'; // Magenta/Purple color
  const RESET = '\x1b[0m';   // Reset color
  
  console.log('\n' + '='.repeat(70));
  console.log('🔐 STRIPE WEBHOOK SECRET');
  console.log('='.repeat(70));
  console.log(`\n${PURPLE}${secret}${RESET}\n`);
  console.log('📋 Copy this secret and add it to your .env.local:');
  console.log(`   STRIPE_WEBHOOK_SECRET=${PURPLE}${secret}${RESET}`);
  console.log('\n' + '='.repeat(70) + '\n');
}

function main() {
  console.log('🚀 Starting Stripe webhook listener...');
  console.log(`📡 Forwarding webhooks to: http://${WEBHOOK_ENDPOINT}\n`);

  // Check if Stripe CLI is available
  // Check if Stripe CLI is available first
  const { execSync } = require('child_process');
  try {
    execSync('stripe --version', { stdio: 'pipe' });
  } catch (error) {
    console.error('\n❌ Stripe CLI not found!');
    console.error('   Install it with: brew install stripe/stripe-cli/stripe');
    console.error('   Or download from: https://stripe.com/docs/stripe-cli\n');
    process.exit(1);
  }

  console.log('🔐 Starting Stripe webhook listener...');
  console.log('   Make sure you are authenticated: stripe login');
  console.log('   If you see authentication errors, run: stripe login\n');

  const stripeProcess = spawn('stripe', [
    'listen',
    '--forward-to',
    `http://${WEBHOOK_ENDPOINT}`,
    // Don't use --print-secret as it may cause the process to exit
    // The secret will appear in the output naturally
  ], {
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: false,
    // Don't kill the process when parent exits
    detached: false
  });

  let secretFound = false;
  let buffer = '';
  let errorBuffer = '';

  // Handle stdout - Stripe CLI outputs the secret here
  stripeProcess.stdout.on('data', (data) => {
    const output = data.toString();
    buffer += output;
    process.stdout.write(output); // Pass through to console

    // Try to extract secret from accumulated buffer
    if (!secretFound) {
      const secret = extractSecretFromLine(buffer);
      if (secret) {
        secretFound = true;
        displaySecretInfo(secret);
        // writeSecretToFile(secret); // Disabled: do not create .stripe-webhook-secret file
      }
    }
  });

  // Handle stderr - Stripe CLI may output errors or info here
  stripeProcess.stderr.on('data', (data) => {
    const output = data.toString();
    buffer += output;
    errorBuffer += output;
    process.stderr.write(output); // Pass through to console

    // Try to extract secret from stderr too (sometimes it appears here)
    if (!secretFound) {
      const secret = extractSecretFromLine(buffer);
      if (secret) {
        secretFound = true;
        displaySecretInfo(secret);
        // writeSecretToFile(secret); // Disabled: do not create .stripe-webhook-secret file
      }
    }
  });

  // Handle process exit
  stripeProcess.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`\n❌ Stripe CLI exited with code ${code}`);
      
      // Check for specific error types
      const errorText = errorBuffer.toLowerCase();
      
      if (errorText.includes('api_key_expired') || errorText.includes('expired api key')) {
        console.error('\n🔑 Your Stripe API key has expired!');
        console.error('   To fix this, re-authenticate with Stripe CLI:');
        console.error('   1. Run: stripe login');
        console.error('   2. Follow the authentication flow');
        console.error('   3. Restart: npm run dev:ngrok\n');
      } else if (errorText.includes('authorization failed') || errorText.includes('401')) {
        console.error('\n🔐 Stripe CLI authentication failed!');
        console.error('   To fix this:');
        console.error('   1. Run: stripe login');
        console.error('   2. Follow the authentication flow');
        console.error('   3. Restart: npm run dev:ngrok\n');
      } else {
        console.error('   Make sure Stripe CLI is installed: brew install stripe/stripe-cli/stripe');
        console.error('   And that you are authenticated: stripe login\n');
      }
      
      // Exit with code 0 to prevent crashing the entire dev:ngrok process
      // The user can still use ngrok and Next.js, just without Stripe webhooks
      console.error('⚠️  Continuing without Stripe webhook listener...');
      console.error('   You can test webhooks manually or fix authentication and restart.\n');
      process.exit(0);
    } else if (code === 0) {
      // If exit code is 0, it might have exited normally but we want it to keep running
      // This shouldn't happen normally, but log it for debugging
      console.log('\n⚠️  Stripe CLI exited normally (code 0). This might indicate an issue.');
      console.log('   The listener should keep running. If webhooks aren\'t working, try:');
      console.log('   1. Run: stripe login');
      console.log('   2. Restart: npm run dev:ngrok\n');
    }
  });

  // Handle process errors (e.g., command not found)
  stripeProcess.on('error', (error) => {
    if (error.code === 'ENOENT') {
      console.error('\n❌ Stripe CLI not found!');
      console.error('   Install it with: brew install stripe/stripe-cli/stripe');
      console.error('   Or download from: https://stripe.com/docs/stripe-cli\n');
    } else {
      console.error('\n❌ Error starting Stripe CLI:', error.message);
    }
    process.exit(1);
  });

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n\n🛑 Shutting down Stripe webhook listener...');
    stripeProcess.kill('SIGINT');
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    stripeProcess.kill('SIGTERM');
    process.exit(0);
  });
}

main();
