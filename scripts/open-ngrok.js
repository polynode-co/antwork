#!/usr/bin/env node

/**
 * Script to wait for Next.js and ngrok to start, then open the public URL in browser
 * Ensures both services are ready before opening browser
 */

const http = require('http');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const NGROK_API = 'http://127.0.0.1:4040/api/tunnels';
const NEXTJS_URL = 'http://localhost:3000';
const MAX_RETRIES = 60; // Try for 60 seconds (Next.js can take longer)
const RETRY_DELAY = 1000; // 1 second
const STRIPE_SECRET_FILE = path.resolve(__dirname, '..', '.stripe-webhook-secret');

function checkService(url, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      // Any response means the service is up
      resolve(true);
      req.destroy();
    });

    req.on('error', (error) => {
      // Connection refused or other errors mean service is not ready
      reject(error);
    });

    req.setTimeout(timeout, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
  });
}

function waitForNextJS() {
  return new Promise(async (resolve) => {
    console.log('⏳ Waiting for Next.js to start...');
    for (let i = 0; i < MAX_RETRIES; i++) {
      try {
        await checkService(NEXTJS_URL);
        console.log('✅ Next.js is ready!');
        resolve();
        return;
      } catch (error) {
        if (i < MAX_RETRIES - 1) {
          await new Promise(r => setTimeout(r, RETRY_DELAY));
        } else {
          console.log('⚠️  Next.js did not start in time, but continuing...');
          resolve(); // Continue anyway
        }
      }
    }
  });
}

function getNgrokUrl() {
  return new Promise((resolve, reject) => {
    const req = http.get(NGROK_API, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const tunnels = json.tunnels || [];

          // Pick the tunnel that fronts NEXT, not just the first one.
          //
          // This used to take `tunnels[0]` because dev:ngrok only ever opened
          // one. dev:full opens two, and ngrok returns them in its own order —
          // observed agent-first — so the browser opened the agent origin and
          // landed on `{"detail":"Not Found"}`. The agent has no `/` route;
          // it serves /health, /mcp, /oauth/* and /.well-known/*, so that 404
          // is correct behaviour and reads exactly like a broken tunnel.
          //
          // `config.addr` is the discriminator that works in both modes: the
          // tunnel name is ours only under dev:full (`app` / `agent`), while
          // dev:ngrok gets an ngrok-generated one.
          const forPort3000 = (t) => String(t.config?.addr || '').endsWith(':3000');
          const https = tunnels.filter((t) => t.proto === 'https');
          const http = tunnels.filter((t) => t.proto === 'http');
          const tunnel =
            https.find(forPort3000) ||
            http.find(forPort3000) ||
            https.find((t) => t.name === 'app') ||
            https[0] ||
            http[0];

          if (tunnel && tunnel.public_url) {
            resolve(tunnel.public_url);
          } else {
            reject(new Error('No tunnel found'));
          }
        } catch (error) {
          reject(error);
        }
      });
    });

    req.on('error', (error) => {
      reject(error);
    });

    req.setTimeout(5000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
  });
}

function copyToClipboard(url) {
  return new Promise((resolve, reject) => {
    // macOS 'pbcopy' reads the URL on stdin: no shell, so the URL is never parsed as a command.
    const child = execFile('pbcopy', (error) => {
      if (error) {
        // Non-critical, just warn
        console.warn(`Could not copy to clipboard: ${error.message}`);
      }
      resolve();
    });
    child.stdin.end(url);
  });
}

function openBrowser(url) {
  return new Promise((resolve, reject) => {
    // macOS 'open', with the URL as an argument rather than shell text.
    execFile('open', [url], (error) => {
      if (error) {
        console.error(`Failed to open browser: ${error.message}`);
        reject(error);
      } else {
        console.log(`✅ Opened ${url} in browser`);
        resolve();
      }
    });
  });
}

function checkStripeWebhookSecret() {
  try {
    if (fs.existsSync(STRIPE_SECRET_FILE)) {
      const secret = fs.readFileSync(STRIPE_SECRET_FILE, 'utf8').trim();
      if (secret && secret.startsWith('whsec_')) {
        console.log('\n💳 Stripe webhook listener detected!');
        console.log(`   Webhook secret: ${secret.substring(0, 20)}...`);
        console.log('   💡 Make sure STRIPE_WEBHOOK_SECRET is set in your .env.local');
        console.log('   💡 The secret is also saved in .stripe-webhook-secret (gitignored)\n');
        return secret;
      }
    }
  } catch (error) {
    // Non-critical, just continue
  }
  return null;
}

async function waitForNgrok() {
  console.log('⏳ Waiting for ngrok to start...');
  let ngrokUrl = null;
  
  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      ngrokUrl = await getNgrokUrl();
      console.log(`✅ ngrok tunnel ready: ${ngrokUrl}`);
      
      // Give ngrok a moment to fully establish the connection
      await new Promise(resolve => setTimeout(resolve, 2000));
      break;
    } catch (error) {
      if (i === MAX_RETRIES - 1) {
        console.log('\n⚠️  ngrok did not start in time. Run manually: npm run dev:local');
        process.exit(0);
      }
      
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
    }
  }
  
  if (!ngrokUrl) {
    console.log('⚠️  Could not get ngrok URL');
    return;
  }
  
  // Check if this is a fixed domain (same URL each time)
  const isFixedDomain = ngrokUrl.includes('.ngrok-free.dev') || ngrokUrl.includes('.ngrok.app');
  if (isFixedDomain) {
    console.log(`🔒 Fixed ngrok domain detected - this URL will stay the same!`);
    console.log(`💡 Tip: Set NEXT_PUBLIC_APP_URL=${ngrokUrl} in your .env for local development`);
    console.log(`   This allows Cloud Tasks to work locally as if in the cloud!`);
  }
  
  console.log(`📋 URL copied to clipboard!`);
  await copyToClipboard(ngrokUrl);
  
  // Check for Stripe webhook secret
  await new Promise(resolve => setTimeout(resolve, 1000)); // Give Stripe listener time to write secret
  checkStripeWebhookSecret();
  
  await openBrowser(ngrokUrl);
}

async function main() {
  // First wait for Next.js to be ready
  await waitForNextJS();

  // No ngrok, no tunnel to wait for (`start-ngrok.js` stepped aside): open
  // the app where it is.
  if (!require('./lib/dev-env').hasCommand('ngrok')) {
    await openBrowser(NEXTJS_URL).catch(() => {});
    return;
  }

  // Then wait for ngrok and open browser
  await waitForNgrok();
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});

