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
 *                      dies at discovery.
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
const { buildMcpApps, describe } = require('./lib/mcp-apps');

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

const agentUrl = readEnv('AGENT_URL');
const appUrl = readEnv('APP_URL');

if (!agentUrl) {
  console.warn(
    [
      '',
      '  ⚠️  AGENT_URL is not set, so the agent will advertise its PRODUCTION',
      '     origin in OAuth discovery and an MCP client will not reach this',
      '     process. Local tool calls over http still work; the OAuth flow',
      '     does not. Set AGENT_URL to your reserved agent ngrok domain.',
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
const env = { ...agentEnv(), ...process.env };
if (agentUrl) env.AGENT_SERVICE_URL = agentUrl;
if (appUrl) env.NEXTJS_PUBLIC_URL = appUrl;

/**
 * The iframes the agent serves are build output, and `dist/` is gitignored —
 * only the Docker `mcp-apps` stage ever built it. So a local agent served
 * whatever this machine last built, and pulling new iframe code changed
 * nothing visible. Building here is the difference between "my change isn't
 * showing up" and it showing up.
 *
 * Skips whatever is already newer than its sources, so a warm start is a
 * handful of `stat` calls. `SKIP_MCP_APP_BUILD=1` opts out entirely for
 * anyone iterating on the Python side who does not want to pay even that.
 */
if (process.env.SKIP_MCP_APP_BUILD !== '1') {
  const summary = buildMcpApps({ root: ROOT });
  const line = describe(summary);
  if (summary.built.length || summary.failed.length) {
    console.log(`🧩 mcp apps: ${line}`);
  }
}

console.log(`🐍 agent-service on :${PORT}${agentUrl ? ` (public ${agentUrl})` : ''}`);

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
