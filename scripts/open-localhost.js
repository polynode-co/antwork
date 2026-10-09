#!/usr/bin/env node

/**
 * Waits for the Next.js dev server and opens it in the browser.
 *
 * This used to hardcode `http://localhost:3000` and treat any HTTP response at
 * all as "Next is ready". Both assumptions were wrong at once whenever anything
 * else already held 3000: `next dev` quietly moves to 3001, the unrelated
 * server on 3000 answered the probe, and this script opened a tab on it. The
 * symptom was the app "opening on localhost:3000 with a 404" — the 404 came
 * from the squatter, and the real app was one port over.
 *
 * So: scan the ports Next walks, and only accept a server that is actually
 * Next. If none is found, say so rather than opening a tab we know is wrong.
 *
 * "Actually Next" was still not enough: another project's `next dev` left on
 * 3001 answered first while ours was still compiling on 3000, and got the tab.
 * So when it can, the probe asks for this repo's IndexNow key file
 * (`public/<key>.txt`, whose body is its own name), which no other app serves.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { exec } = require('child_process');

const START_PORT = Number(process.env.PORT) || 3000;
// Next increments from its preferred port when the port is taken. Ten is well
// past any realistic pile-up and keeps the probe cheap.
const PORT_SCAN_COUNT = 10;
const MAX_RETRIES = 60; // Try for ~60 seconds
const RETRY_DELAY = 1000;
const PROBE_TIMEOUT = 2000;

/**
 * Fetch a URL and return { status, headers, body }, or null if nothing answered.
 * Body is capped: we only need the head of the document to identify Next.
 */
function probe(url, timeout = PROBE_TIMEOUT) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (body.length < 64 * 1024) body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });

    req.on('error', () => resolve(null));
    req.setTimeout(timeout, () => {
      req.destroy();
      resolve(null);
    });
  });
}

/**
 * Is this response the Next dev server?
 *
 * `poweredByHeader: false` in next.config.mjs means we cannot rely on
 * `x-powered-by`, so identify the app by its own asset paths. Every page Next
 * renders references `/_next/`, and nothing else on a random port will.
 */
function looksLikeNext(res) {
  if (!res) return false;
  const poweredBy = String(res.headers['x-powered-by'] || '').toLowerCase();
  if (poweredBy.includes('next')) return true;
  return res.status < 400 && res.body.includes('/_next/');
}

// The IndexNow key file: a public `<key>.txt` whose content is `<key>`.
const OWN_KEY = (() => {
  try {
    const dir = path.join(__dirname, '..', 'public');
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.txt'))
      .map((f) => f.slice(0, -4))
      .find((key) => fs.readFileSync(path.join(dir, `${key}.txt`), 'utf8').trim() === key);
  } catch {
    return undefined;
  }
})();

/** Is the Next server on this port this repo's app, not another project's? */
async function isThisApp(port) {
  if (!OWN_KEY) return true; // no fingerprint available; fall back to "is Next"
  const res = await probe(`http://localhost:${port}/${OWN_KEY}.txt`);
  return Boolean(res) && res.status === 200 && res.body.trim() === OWN_KEY;
}

let warnedAboutPreferredPort = false;

async function findNextPort() {
  for (let i = 0; i < PORT_SCAN_COUNT; i++) {
    const port = START_PORT + i;
    const res = await probe(`http://localhost:${port}/`);
    if (looksLikeNext(res) && (await isThisApp(port))) return port;
    if (res && i === 0 && !warnedAboutPreferredPort) {
      // Something is on the preferred port but it is not us. Worth naming once,
      // because it is why the dev server is about to land somewhere else. Once,
      // not per retry: this runs inside a 60-iteration wait loop.
      warnedAboutPreferredPort = true;
      console.log(`ℹ️  Port ${port} is taken by something that is not Next.js (HTTP ${res.status}).`);
    }
  }
  return null;
}

function openBrowser(url) {
  return new Promise((resolve) => {
    // macOS 'open'. Failure here is not worth killing the dev server over.
    exec(`open "${url}"`, (error) => {
      if (error) {
        console.error(`Failed to open browser: ${error.message}`);
      } else {
        console.log(`✅ Opened ${url} in browser`);
      }
      resolve();
    });
  });
}

async function waitForNextJS() {
  console.log('⏳ Waiting for Next.js to start...');

  for (let i = 0; i < MAX_RETRIES; i++) {
    const port = await findNextPort();
    if (port) {
      console.log('✅ Next.js is ready!');
      await openBrowser(`http://localhost:${port}`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
  }

  // Deliberately no fallback open. Opening a URL we could not verify is what
  // produced the 404 tab this script exists to avoid.
  console.log(
    `⚠️  Could not find a Next.js dev server on ports ${START_PORT}-${START_PORT + PORT_SCAN_COUNT - 1}. Not opening a browser.`
  );
}

waitForNextJS().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
