#!/usr/bin/env node

/**
 * Shared resolution for the local dev stack's URLs and ports.
 *
 * `dev:full` runs five processes that all have to agree on three facts: which
 * public hostname the app is on, which one the agent-service is on, and which
 * local port the agent listens on. Every one of those is already written down
 * in `.env`, so this module is the single place that reads them — the failure
 * mode when they drift is silent, not loud (see `preflight-dev-port.js` for
 * the morning that cost).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/**
 * Read one key with the same precedence Next.js uses, so what these scripts
 * resolve is what the running app resolves. `stripe-listener.js` reads its key
 * the same way for the same reason.
 */
function readEnv(key) {
  for (const file of ['.env.local', '.env']) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) continue;
    const parsed = require('dotenv').parse(fs.readFileSync(full));
    if (parsed[key]) return parsed[key].trim();
  }
  return null;
}

/**
 * The hostname of `url` when it is an ngrok host, else null.
 *
 * A tunnel bound to a random domain is worse than no tunnel for OAuth: the
 * redirect_uri the platform sends the user back to is built from the env var,
 * not from the tunnel, so the callback lands nowhere. Callers warn on null
 * rather than guessing.
 */
function ngrokDomain(url) {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return host.includes('ngrok') ? host : null;
  } catch {
    return null;
  }
}

/**
 * The local port the agent-service listens on.
 *
 * `.env` already pins this indirectly through NEXT_PUBLIC_AGENT_SERVICE_URL,
 * which is what the consent page falls back to, so deriving it from there
 * keeps one number in one place. AGENT_PORT overrides when the two genuinely
 * need to differ (e.g. the public URL is a tunnel).
 */
function agentPort() {
  const explicit = readEnv('AGENT_PORT');
  if (explicit && /^\d+$/.test(explicit)) return Number(explicit);
  const fromUrl = readEnv('NEXT_PUBLIC_AGENT_SERVICE_URL');
  try {
    const port = fromUrl ? new URL(fromUrl).port : '';
    if (port) return Number(port);
  } catch {
    // Not a URL we can parse; fall through to the default.
  }
  return 8081;
}

/**
 * Every key in `agent-service/.env`, as a plain object.
 *
 * The agent-service is a uv project started with `uv run uvicorn`, and NOTHING
 * loads this file: there is no `load_dotenv` anywhere in `agent-service/app/`,
 * and `uv run` does not read `.env` on its own. So every value in it was inert
 * locally — including `GOOGLE_CLOUD_PROJECT`, which meant Firestore fell back
 * to resolving the project from the developer's gcloud ADC and quietly followed
 * whichever repo they last authenticated for.
 *
 * Read here rather than in Python so one module owns dev env resolution, the
 * same way `readEnv` already does for the root `.env`.
 *
 * Returns {} when the file is absent — a fresh clone has no `.env`, and the
 * warnings above already cover what that costs.
 */
function agentEnv() {
  const full = path.join(ROOT, 'agent-service', '.env');
  if (!fs.existsSync(full)) return {};
  return require('dotenv').parse(fs.readFileSync(full));
}

/**
 * Whether `name` is on PATH. ngrok and the Stripe CLI are optional for a
 * stack on the emulators, so their scripts step aside when absent instead of
 * failing with a message about something else.
 */
function hasCommand(name) {
  try {
    require('child_process').execSync(`command -v ${name}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

module.exports = { ROOT, readEnv, ngrokDomain, agentPort, agentEnv, hasCommand };
