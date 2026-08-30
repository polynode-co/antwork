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
const { ROOT, readEnv, agentPort } = require('./lib/dev-env');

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

const env = { ...process.env };
if (agentUrl) env.AGENT_SERVICE_URL = agentUrl;
if (appUrl) env.NEXTJS_PUBLIC_URL = appUrl;

console.log(`🐍 agent-service on :${PORT}${agentUrl ? ` (public ${agentUrl})` : ''}`);

const child = spawn(
  'uv',
  ['run', 'uvicorn', 'app.main:app', '--reload', '--host', '127.0.0.1', '--port', String(PORT)],
  { cwd, env, stdio: 'inherit' }
);
child.on('exit', (code) => process.exit(code ?? 0));
