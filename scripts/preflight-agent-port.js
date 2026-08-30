#!/usr/bin/env node

/**
 * Refuse to start `dev:full` when the agent-service port is already taken.
 *
 * The sibling of `preflight-dev-port.js`, and it exists for the same reason a
 * port collision is worth stopping for rather than working around: uvicorn
 * does NOT move off a busy port — it exits — but by then `concurrently` has
 * already started the other four processes, so you get an app, two tunnels and
 * a Stripe listener all pointed at an agent that is not running, or worse, at
 * whichever stale agent already owns the port.
 *
 * A stale agent is the dangerous case. It answers, so nothing looks broken;
 * it just serves yesterday's MCP tool definitions to a connector you are
 * trying to test today.
 *
 * This checkout is shared by several sessions, so the process holding the port
 * may be someone else's. Report it and let the human decide, the same way the
 * 3000 preflight does.
 */

const { execSync } = require('child_process');
const { agentPort } = require('./lib/dev-env');

const PORT = agentPort();

function holder() {
  try {
    const pid = execSync(`lsof -nP -iTCP:${PORT} -sTCP:LISTEN -t`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()
      .split('\n')[0];
    if (!pid) return null;
    const detail = execSync(`ps -o lstart=,command= -p ${pid}`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    return { pid, detail };
  } catch {
    // lsof exits non-zero when nothing is listening, which is the good case.
    return null;
  }
}

const busy = holder();
if (!busy) {
  process.exit(0);
}

console.error(
  [
    '',
    `  Port ${PORT} is already in use, so the agent-service cannot start.`,
    '',
    `    pid ${busy.pid}  ${busy.detail}`,
    '',
    '  uvicorn exits on a busy port rather than moving, but the app, both',
    '  tunnels and the Stripe listener would start anyway and point at the',
    '  process above. If that is an older agent it will answer normally and',
    '  serve stale MCP tool definitions.',
    '',
    '  Free the port, then try again:',
    '',
    `      kill ${busy.pid}`,
    '',
  ].join('\n')
);
process.exit(1);
