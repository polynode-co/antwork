#!/usr/bin/env node

/**
 * Stripe CLI Listener Wrapper
 * 
 * Runs `stripe listen` and extracts the webhook signing secret from output.
 * The secret is displayed prominently for easy copying to .env.local
 */

const { spawn } = require('child_process');
const { superviseChild } = require('./lib/child-shutdown');
const path = require('path');
const fs = require('fs');

const WEBHOOK_ENDPOINT = 'localhost:3000/api/stripe/webhook';

/**
 * Bind the listener to the SAME Stripe account the app talks to.
 *
 * Without this the CLI falls back to whatever `stripe login` last authorised,
 * which is a different account from the one `.env` points at. Observed on
 * 2026-08-27: the app was on the `dev.antwork.io` sandbox account while the
 * CLI was on the `antwork.io` test-mode account. The listener printed "Ready!" and a signing secret and then sat there
 * for hours receiving NOTHING, because it was subscribed to an account the app
 * never wrote to. Every webhook-dependent behaviour looked broken locally and
 * only worked on deployed dev.
 *
 * There is no error state for this in the CLI — a listener on the wrong account
 * is indistinguishable from a correct one that is simply idle. So the binding
 * has to be explicit, and the account it resolved to has to be printed.
 */
function loadAppStripeKey() {
  // Same precedence Next.js uses, so what the listener binds to is what the
  // running app authenticates with.
  for (const file of ['.env.local', '.env']) {
    const full = path.resolve(__dirname, '..', file);
    if (!fs.existsSync(full)) continue;
    const parsed = require('dotenv').parse(fs.readFileSync(full));
    if (parsed.STRIPE_SECRET_KEY) {
      return { key: parsed.STRIPE_SECRET_KEY, source: file, webhookSecret: parsed.STRIPE_WEBHOOK_SECRET };
    }
  }
  return null;
}

async function describeAccount(key) {
  try {
    const res = await fetch('https://api.stripe.com/v1/account', {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return null;
    const body = await res.json();
    return {
      id: body.id,
      name: body.settings && body.settings.dashboard && body.settings.dashboard.display_name,
    };
  } catch {
    return null;
  }
}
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

function displaySecretInfo(secret, configured) {
  const PURPLE = '\x1b[35m'; // Magenta/Purple color
  const RESET = '\x1b[0m';   // Reset color
  
  console.log('\n' + '='.repeat(70));
  console.log('🔐 STRIPE WEBHOOK SECRET');
  console.log('='.repeat(70));
  console.log(`\n${PURPLE}${secret}${RESET}\n`);
  if (configured === secret) {
    console.log('✅ Matches STRIPE_WEBHOOK_SECRET already in your env.\n');
  } else {
    // The other silent failure: a stale secret makes every forwarded event fail
    // signature verification, which the app answers with a 400 the CLI prints
    // in grey among the successes.
    console.log(`⚠️  Your env has ${configured ? `a DIFFERENT secret (${configured.slice(0, 12)}…)` : 'no STRIPE_WEBHOOK_SECRET'}.`);
    console.log('   Until you update it, every forwarded event fails signature');
    console.log('   verification and the handler never runs.\n');
    console.log('📋 Put this in your .env.local:');
    console.log(`   STRIPE_WEBHOOK_SECRET=${PURPLE}${secret}${RESET}`);
  }
  console.log('\n' + '='.repeat(70) + '\n');
}

async function main() {
  // No key first: a stack without Stripe (a fresh clone on the emulators) has
  // nothing to listen for, whether or not the CLI is installed. And never
  // start keyless: the CLI would fall back to whatever account `stripe login`
  // last authorised, which may not be the account this app talks to, and a
  // listener on the wrong account receives nothing and reports no error.
  const app = loadAppStripeKey();
  if (!app) {
    console.log('No STRIPE_SECRET_KEY in .env.local or .env, so no Stripe webhook listener.');
    console.log('Billing webhooks are not forwarded; the rest of the app runs.\n');
    process.exit(0);
  }

  console.log('🚀 Starting Stripe webhook listener...');
  console.log(`📡 Forwarding webhooks to: http://${WEBHOOK_ENDPOINT}\n`);

  const { execSync } = require('child_process');
  try {
    execSync('stripe --version', { stdio: 'pipe' });
  } catch (error) {
    console.error('\n❌ Stripe CLI not found!');
    console.error('   Install it with: brew install stripe/stripe-cli/stripe');
    console.error('   Or download from: https://stripe.com/docs/stripe-cli\n');
    process.exit(1);
  }

  const account = await describeAccount(app.key);
  console.log('🔐 Starting Stripe webhook listener...');
  if (account) {
    console.log(`   Account: ${account.name || '(unnamed)'} — ${account.id}`);
  } else {
    console.log('   ⚠️  Could not verify the account for this key (offline, or key rejected).');
  }
  console.log(`   Key from: ${app.source}\n`);

  const stripeProcess = spawn('stripe', [
    'listen',
    // Binds to the app's own account. See `loadAppStripeKey`.
    '--api-key',
    app.key,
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
        displaySecretInfo(secret, app.webhookSecret);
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
        displaySecretInfo(secret, app.webhookSecret);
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

  // Graceful shutdown. This used to `process.exit(0)` on the same tick as the
  // kill, so the wrapper reported a clean exit while the Stripe CLI was still
  // shutting down behind it — and if the CLI hung, nothing ever killed it.
  // `superviseChild` waits for the child, then escalates.
  console.log('\n  Ctrl+C once to stop the Stripe listener.');
  superviseChild(stripeProcess, { name: 'stripe listen' });
}

main().catch((error) => {
  console.error('\n❌ Stripe listener failed to start:', error.message);
  process.exit(1);
});
