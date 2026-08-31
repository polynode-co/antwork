#!/usr/bin/env node

/**
 * Build the MCP-App iframes by hand: `npm run mcp-apps`.
 *
 * `dev:full` already does this on start, so this exists for the case where the
 * agent is already running and you have just edited an iframe — the agent
 * re-reads `dist/mcp-app.html` per request, so a rebuild is picked up without
 * restarting anything on this side. (The MCP host still caches the rendered
 * iframe, so you need a fresh tool call to see it.)
 *
 * `--force` rebuilds even what the staleness check would skip, for when a
 * bundle is suspect and you want the question settled.
 */

const { ROOT } = require('./lib/dev-env');
const { buildMcpApps, describe, appDirs } = require('./lib/mcp-apps');
const fs = require('fs');
const path = require('path');

const force = process.argv.includes('--force');

if (force) {
  // Cheapest honest way to force: drop the outputs the check compares against.
  const { appsRoot, apps } = appDirs(ROOT);
  for (const app of apps) {
    const dist = path.join(appsRoot, app, 'dist', 'mcp-app.html');
    if (fs.existsSync(dist)) fs.rmSync(dist);
  }
}

const summary = buildMcpApps({ root: ROOT });
console.log(`mcp apps: ${describe(summary) || 'nothing to do'}`);
process.exit(summary.failed.length > 0 ? 1 : 0);
