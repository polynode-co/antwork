#!/usr/bin/env node

/**
 * Start ngrok on the SAME host the app thinks it is served from.
 *
 * Every OAuth redirect_uri and every Stripe return URL is built from `APP_URL`
 * (see `src/app/api/socials/*` and `src/lib/billing/account-subscription.ts`).
 * If the tunnel is on a different hostname, the platform sends the user to a
 * URL that is not the tunnel and the callback dies — the connect flow simply
 * stops, with nothing obviously wrong locally.
 *
 * `ngrok http 3000` allocates a RANDOM hostname, so that mismatch was the
 * default. Deriving the domain from `APP_URL` makes the two impossible to
 * drift, and means anyone with their own reserved domain gets theirs without
 * editing this file.
 *
 * Falls back to a random tunnel when APP_URL is not an ngrok host, so plain
 * localhost development is unaffected.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function readAppUrl() {
  const envPath = path.resolve(__dirname, '..', '.env');
  try {
    const line = fs
      .readFileSync(envPath, 'utf8')
      .split('\n')
      .find((l) => l.startsWith('APP_URL='));
    return line ? line.slice('APP_URL='.length).trim().replace(/^["']|["']$/g, '') : null;
  } catch {
    return null;
  }
}

const appUrl = readAppUrl();
let domain = null;
try {
  const host = appUrl ? new URL(appUrl).hostname : null;
  if (host && host.endsWith('ngrok.dev')) domain = host;
  else if (host && host.endsWith('ngrok-free.app')) domain = host;
  else if (host && host.includes('ngrok')) domain = host;
} catch {
  // A malformed APP_URL is not worth failing over; fall through to random.
}

const args = ['http', '3000', '--log-level=warn'];
if (domain) {
  args.splice(2, 0, `--domain=${domain}`);
  console.log(`🔗 ngrok bound to ${domain} (from APP_URL)`);
} else {
  console.warn(
    '⚠️  APP_URL is not an ngrok host, so the tunnel gets a random domain.\n' +
      '   OAuth callbacks and Stripe returns are built from APP_URL, so they\n' +
      '   will not come back here. Set APP_URL to your reserved ngrok domain.'
  );
}

const child = spawn('ngrok', args, { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
