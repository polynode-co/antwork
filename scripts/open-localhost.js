#!/usr/bin/env node

/**
 * Script to wait for Next.js to start, then open localhost:3000 in browser
 */

const http = require('http');
const { exec } = require('child_process');

const NEXTJS_URL = `http://localhost:${process.env.PORT || 3000}`;
const MAX_RETRIES = 60; // Try for 60 seconds
const RETRY_DELAY = 1000; // 1 second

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

function openBrowser(url) {
  return new Promise((resolve, reject) => {
    // Use macOS 'open' command
    exec(`open "${url}"`, (error) => {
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

async function waitForNextJS() {
  console.log('⏳ Waiting for Next.js to start...');
  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      await checkService(NEXTJS_URL);
      console.log('✅ Next.js is ready!');
      // Give Next.js a moment to fully start
      await new Promise(resolve => setTimeout(resolve, 1000));
      await openBrowser(NEXTJS_URL);
      return;
    } catch (error) {
      if (i < MAX_RETRIES - 1) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
      } else {
        console.log('⚠️  Next.js did not start in time, but continuing...');
        // Try to open anyway
        await openBrowser(NEXTJS_URL).catch(() => {});
        return;
      }
    }
  }
}

waitForNextJS().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});















































