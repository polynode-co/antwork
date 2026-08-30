#!/usr/bin/env node

/**
 * Kill any existing ngrok processes to avoid "endpoint already online" errors
 *
 * Matches both invocations: `dev:ngrok` runs `ngrok http 3000`, `dev:full`
 * runs `ngrok start --all` (one agent session, two tunnels). Matching only
 * "ngrok http" left a previous dev:full session alive, and the next run then
 * failed with ERR_NGROK_108 — one agent session per authtoken.
 */

const { exec } = require('child_process');

exec('pkill -f "ngrok (http|start)" || true', (error) => {
  // Ignore errors - it's fine if no ngrok processes are running
  if (error && error.code !== 1) {
    console.warn('Warning: Could not kill existing ngrok processes:', error.message);
  }
});











