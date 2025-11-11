#!/usr/bin/env node

/**
 * Kill any existing ngrok processes to avoid "endpoint already online" errors
 */

const { exec } = require('child_process');

exec('pkill -f "ngrok http" || true', (error) => {
  // Ignore errors - it's fine if no ngrok processes are running
  if (error && error.code !== 1) {
    console.warn('Warning: Could not kill existing ngrok processes:', error.message);
  }
});














