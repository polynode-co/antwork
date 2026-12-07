#!/usr/bin/env node

/**
 * Start ngrok on the SAME host the app thinks it is served from.
 *
 * Every OAuth redirect_uri and every Stripe return URL is built from `APP_URL`
 * (see `src/app/api/socials/*` and `src/lib/billing/account-subscription.ts`).
 * If the tunnel is on a different hostname, the platform sends the user to a
 * URL that is not the tunnel and the callback dies — the connect flow simply
 * stops, with nothing obviously wrong locally.
 *
 * `ngrok http 3000` allocates a RANDOM hostname, so that mismatch was the
 * default. Deriving the domain from `APP_URL` makes the two impossible to
 * drift, and means anyone with their own reserved domain gets theirs without
 * editing this file.
 *
 * Falls back to a random tunnel when APP_URL is not an ngrok host, so plain
 * localhost development is unaffected.
 */

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readEnv, ngrokDomain, agentPort, hasCommand } = require('./lib/dev-env');
const { superviseChild } = require('./lib/child-shutdown');

if (!hasCommand('ngrok')) {
  console.log(
    'ngrok is not installed, so no tunnels: the app and the agent are on localhost only.\n' +
      'That covers the emulators and an MCP client on this machine. Platform OAuth\n' +
      'callbacks and remote MCP clients need a public URL (https://ngrok.com).'
  );
  process.exit(0);
}

const appUrl = readEnv('APP_URL');
let domain = null;
try {
  const host = appUrl ? new URL(appUrl).hostname : null;
  if (host && host.endsWith('ngrok.dev')) domain = host;
  else if (host && host.endsWith('ngrok-free.app')) domain = host;
  else if (host && host.includes('ngrok')) domain = host;
} catch {
  // A malformed APP_URL is not worth failing over; fall through to random.
}

const withAgent = process.argv.includes('--with-agent');

const args = ['http', '3000', '--log-level=warn'];
if (domain) {
  args.splice(2, 0, `--domain=${domain}`);
  // `--with-agent` prints its own per-tunnel lines below; don't say it twice.
  if (!withAgent) console.log(`🔗 ngrok bound to ${domain} (from APP_URL)`);
} else {
  console.warn(
    '⚠️  APP_URL is not an ngrok host, so the tunnel gets a random domain.\n' +
      '   OAuth callbacks and Stripe returns are built from APP_URL, so they\n' +
      '   will not come back here. Set APP_URL to your reserved ngrok domain.'
  );
}

/**
 * `--with-agent` (used by `dev:full`) tunnels the agent-service too.
 *
 * It has to be ONE ngrok process with two tunnels, not two processes: ngrok
 * allows a single agent session per authtoken, so a second `ngrok http` exits
 * with ERR_NGROK_108 and takes the whole `concurrently` block's usefulness
 * with it. Multiple tunnels in one session come from a config file.
 *
 * Passing `--config` REPLACES the default config rather than adding to it, so
 * the authtoken in the user's own file would be lost. We pass both paths: the
 * discovered global one first (for the token), then ours (for the tunnels).
 * The token is never read or copied by this script.
 */
function globalConfigPath() {
  try {
    // `ngrok config check` prints "Valid configuration file at <path>".
    const out = execSync('ngrok config check', {
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString();
    const match = out.match(/at (.+?)\s*$/m);
    if (match) return match[1].trim();
  } catch {
    // Fall through to the documented defaults.
  }
  return process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'ngrok', 'ngrok.yml')
    : path.join(os.homedir(), '.config', 'ngrok', 'ngrok.yml');
}

function startBothTunnels() {
  const agentUrl = readEnv('AGENT_URL');
  const agentDomain = ngrokDomain(agentUrl);
  const port = agentPort();

  if (!agentDomain) {
    console.warn(
      '⚠️  AGENT_URL is not an ngrok host, so the agent tunnel gets a random\n' +
        '   domain. The agent advertises its endpoints from AGENT_URL, so an\n' +
        '   MCP client will dial the wrong host and discovery will fail. Set\n' +
        '   AGENT_URL to a reserved ngrok domain.'
    );
  }

  const tunnels = {
    app: { proto: 'http', addr: 3000, ...(domain ? { domain } : {}) },
    agent: { proto: 'http', addr: port, ...(agentDomain ? { domain: agentDomain } : {}) },
  };

  const configPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'antwork-ngrok-')), 'tunnels.yml');
  fs.writeFileSync(
    configPath,
    `version: "3"\ntunnels:\n` +
      Object.entries(tunnels)
        .map(
          ([name, t]) =>
            `  ${name}:\n    proto: ${t.proto}\n    addr: ${t.addr}` +
            (t.domain ? `\n    domain: ${t.domain}` : '')
        )
        .join('\n') +
      '\n'
  );

  console.log(`🔗 ngrok: app :3000 → ${domain ?? '(random)'}`);
  console.log(`🔗 ngrok: agent :${port} → ${agentDomain ?? '(random)'}`);

  return spawn(
    'ngrok',
    ['start', '--all', '--log-level=warn', '--config', globalConfigPath(), '--config', configPath],
    { stdio: 'inherit' }
  );
}

const child = withAgent ? startBothTunnels() : spawn('ngrok', args, { stdio: 'inherit' });

// The diagnostic runs BEFORE `superviseChild`'s own exit handler calls
// `process.exit`, because listeners fire in the order they were added.
child.on('exit', (code) => {
  if (code && withAgent) {
    console.error(
      '\n  ngrok exited. Two simultaneous tunnels need a paid ngrok plan —\n' +
        '  on the free tier the second one is refused (ERR_NGROK_324).\n' +
        '  `npm run dev:ngrok` runs the app tunnel alone.\n'
    );
  }
});

// Not detached: ngrok already leaves on the group signal. This covers a
// SIGTERM aimed at this wrapper alone, which would otherwise strand a tunnel.
superviseChild(child, { name: 'ngrok' });
