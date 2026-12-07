#!/usr/bin/env node

/**
 * Start the FastAPI agent-service for local development.
 *
 * The agent is not part of `npm run dev` or `dev:ngrok` — it is a separate
 * Python process, and until `dev:full` there was no npm entry for it at all.
 *
 * Two env vars decide whether an MCP client can actually complete OAuth
 * against a local agent, and both default to production if unset:
 *
 *   AGENT_SERVICE_URL  the agent's own public origin. `/.well-known/
 *                      oauth-authorization-server` advertises every endpoint
 *                      from it (app/oauth/router.py `_get_base_url`), so if it
 *                      says localhost the client dials localhost and the flow
 *                      dies at discovery. `OAUTH_ISSUER` is the same value under
 *                      its older name and takes precedence in `app/config.py`,
 *                      so this sets both.
 *   NEXTJS_PUBLIC_URL  where `/oauth/authorize` sends the user to consent
 *                      (`_get_nextjs_url`). Must be the APP tunnel, not the
 *                      agent one.
 *
 * We pass them from `.env`'s AGENT_URL / APP_URL so the tunnel the sibling
 * ngrok process opens and the URLs the agent advertises cannot disagree.
 */

const { spawn, execSync } = require('child_process');
const path = require('path');
const { ROOT, readEnv, agentPort, agentEnv } = require('./lib/dev-env');
const { superviseChild } = require('./lib/child-shutdown');
const { emulatorEnv } = require('./lib/emulators');

const PORT = agentPort();
const cwd = path.join(ROOT, 'agent-service');

try {
  execSync('uv --version', { stdio: 'ignore' });
} catch {
  console.error(
    [
      '',
      '  `uv` is not on PATH, and the agent-service is a uv project.',
      '',
      '      brew install uv',
      '',
      '  Then run `uv sync --extra dev` in agent-service/ once.',
      '',
    ].join('\n')
  );
  process.exit(1);
}

// Unset, the agent's own default is Antwork's production origin, and an MCP
// client that follows OAuth discovery signs in there instead of here. This
// process is on localhost, so that is the origin to advertise until `.env`
// names a public one: an MCP client on this machine signs in with no tunnel.
const configuredAgentUrl = readEnv('AGENT_URL');
const agentUrl = configuredAgentUrl || `http://localhost:${PORT}`;
const appUrl = readEnv('APP_URL');

if (!configuredAgentUrl) {
  console.warn(
    [
      '',
      `  ⚠️  AGENT_URL is not set, so the agent advertises ${agentUrl}.`,
      '     An MCP client on this machine can sign in; one elsewhere',
      '     (claude.ai, ChatGPT) needs a public origin. Set AGENT_URL to',
      '     your reserved agent ngrok domain for that.',
      '',
    ].join('\n')
  );
}

/**
 * `agent-service/.env` first, then the real environment, then what we resolved.
 *
 * The file goes UNDER `process.env` on purpose: an explicit
 * `GOOGLE_CLOUD_PROJECT=... npm run dev:full` has to keep winning, which is the
 * standard dotenv contract and the only override path someone has mid-debug.
 *
 * Nothing read this file before — see `agentEnv` — so `GOOGLE_CLOUD_PROJECT`,
 * `FIREBASE_STORAGE_BUCKET`, `APP_ENV` and the OAuth secrets were all absent
 * from the process the whole time. The visible symptom was Firestore following
 * the developer's gcloud instead of this repo's project; the quieter one was
 * every agent log line reading `"app_env": "unknown"`.
 */
/**
 * Secrets the agent shares with Next.js, which therefore live in the ROOT
 * `.env` rather than `agent-service/.env`.
 *
 * `MCP_CONNECT_SECRET` is the one that bit. The agent SIGNS a connect token
 * with it and Next.js VERIFIES the signature, so the two sides must hold the
 * same value — a second copy in `agent-service/.env` is a value that can drift,
 * and drift here fails silently: the signature simply does not verify. So the
 * root `.env` owns it and this passes it through.
 *
 * Until it did, `agentEnv()` could not see it (wrong file) and nothing else
 * passed it, so `list_social_accounts` logged an exception on every call and
 * every account came back with `reauthUrl: null` — the user is told to
 * reconnect an account and given no link to do it with.
 */
const SHARED_WITH_NEXTJS = ['MCP_CONNECT_SECRET'];

const shared = {};
for (const key of SHARED_WITH_NEXTJS) {
  const value = readEnv(key);
  if (value) shared[key] = value;
}

// Layered lowest to highest: the agent's own file, then the secrets it shares
// with Next.js, then anything the shell exported — so a deliberate override
// still wins, and a stale copy in `agent-service/.env` does not.
const env = { ...agentEnv(), ...shared, ...process.env };
// `dev:emu` only (empty otherwise): Firestore and Auth to the local emulators.
// Last, so a stale GOOGLE_CLOUD_PROJECT in the file cannot split the agent from
// the database the browser is using. See scripts/lib/emulators.js.
Object.assign(env, emulatorEnv());
// Both names, because `app/config.py` reads OAUTH_ISSUER FIRST and falls back
// to AGENT_SERVICE_URL. Setting only the fallback left a stale
// `OAUTH_ISSUER=http://localhost:8081` in `agent-service/.env` winning, so the
// startup line printed the ngrok origin while discovery advertised localhost
// and claude.ai's "Couldn't register with the sign-in service" was the only
// symptom. One value, under every name the agent will look for it.
env.AGENT_SERVICE_URL = agentUrl;
env.OAUTH_ISSUER = agentUrl;
if (appUrl) env.NEXTJS_PUBLIC_URL = appUrl;

// Every log line reads `"app_env": "unknown"` without this, and the error
// bridge fingerprints as `service:agent:unknown`. Terraform sets it on both
// Cloud Run services; nothing set it locally.
if (!env.APP_ENV) env.APP_ENV = 'local';

if (!env.MCP_CONNECT_SECRET) {
  console.warn(
    [
      '',
      '  ⚠️  MCP_CONNECT_SECRET is not set, so MCP connect and re-auth links',
      '     will come back null. Set it in the ROOT .env — the agent signs',
      '     with it and Next.js verifies with it, so it has to be one value.',
      '',
    ].join('\n')
  );
}

// `app/oauth/jwt_utils.py` signs MCP access tokens with it and has no default,
// so without it every MCP sign-in ends in a 500 at the token exchange.
if (!env.OAUTH_JWT_SECRET) {
  console.warn(
    [
      '',
      '  ⚠️  OAUTH_JWT_SECRET is not set, so an MCP client cannot finish',
      '     signing in (the token exchange fails). Set it in',
      '     agent-service/.env: openssl rand -base64 48',
      '',
    ].join('\n')
  );
}

console.log(`🐍 agent-service on :${PORT} (public ${agentUrl})`);

/**
 * `detached: true` puts uv, uvicorn's reload supervisor and the server it forks
 * into ONE process group of their own, which is the only handle that reaches
 * all three.
 *
 * This is the process that hung `dev:full`. Ctrl+C signals the terminal's
 * foreground group, so this wrapper died instantly while uvicorn's two-stage
 * shutdown was still in its first stage — and the survivor went on holding the
 * stdout pipe `concurrently` reads, which is what kept the whole run alive with
 * nothing left to print. Measured: two orphaned uvicorn processes every time.
 *
 * Detaching also means the terminal no longer signals them behind our back, so
 * `superviseChild` is the only route in: one signal to the group, then SIGKILL
 * to the group if they are still there.
 */
const child = spawn(
  'uv',
  ['run', 'uvicorn', 'app.main:app', '--reload', '--host', '127.0.0.1', '--port', String(PORT)],
  { cwd, env, stdio: 'inherit', detached: true }
);

superviseChild(child, { name: 'agent-service', detached: true });
