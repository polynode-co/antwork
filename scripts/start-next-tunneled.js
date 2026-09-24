#!/usr/bin/env node

/**
 * `next dev` with the agent's PUBLIC origin injected.
 *
 * `.env` pins NEXT_PUBLIC_AGENT_SERVICE_URL to http://localhost:8081, which is
 * right for `npm run dev` — the consent page runs in a browser on this machine
 * and can reach it. Under `dev:full` it is wrong: the page may be loaded
 * through the app tunnel from anywhere, and its POST to /oauth/callback has to
 * go through the agent tunnel or the authorization silently fails at the last
 * step, after the user has already approved.
 *
 * NEXT_PUBLIC_* is inlined at compile time, so this has to be in the
 * environment `next dev` itself is spawned with — setting it later does
 * nothing. Overriding it here rather than in `.env` keeps the plain
 * `npm run dev` path on localhost, where it belongs.
 */

const { spawn } = require('child_process');
const { readEnv } = require('./lib/dev-env');
const { superviseChild } = require('./lib/child-shutdown');
const { emulatorEnv, emulatorsRequested } = require('./lib/emulators');

const agentUrl = readEnv('AGENT_URL');
// `dev:emu` only; empty otherwise. See scripts/lib/emulators.js.
const env = { ...process.env, ...emulatorEnv() };
if (emulatorsRequested()) console.log('🧪 Firestore + Auth -> local emulators');

if (agentUrl) {
  env.NEXT_PUBLIC_AGENT_SERVICE_URL = agentUrl;
  console.log(`🌐 consent page will call the agent at ${agentUrl}`);
} else {
  console.warn(
    '⚠️  AGENT_URL is not set, so the consent page keeps its .env value\n' +
      '   (localhost). That works only when the browser is on this machine.'
  );
}

// NOT detached, unlike the agent: `next dev` reads the terminal, and it stops
// on the group signal by itself. The supervisor is here for the other route in
// — a SIGTERM aimed at this wrapper alone, which would otherwise leave the dev
// server running with nothing holding its handle.
const child = spawn('next', ['dev'], { stdio: 'inherit', env });

superviseChild(child, { name: 'next dev' });
