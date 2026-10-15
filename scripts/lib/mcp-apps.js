/**
 * Build the MCP-App iframes for local development.
 *
 * `agent-service/app/mcp/apps/<app>/dist/mcp-app.html` is what the agent
 * actually serves (`_serve_app_html` reads it per request), and `dist/` is
 * gitignored — it exists only where something ran Vite. In the deploy that is
 * the `mcp-apps` Docker stage. Locally, nothing did: `git pull` brought the
 * `src/` of every app while the served bundle stayed whatever this machine
 * last built, and the panel in the chat kept rendering a design from weeks
 * ago with no error anywhere to say so. Measured on one checkout: 18 days
 * stale, still carrying a component that had been deleted.
 *
 * So `dev:full` builds them. The staleness check below keeps that honest —
 * a warm start does one `stat` sweep per app and skips, so the common case costs
 * milliseconds and only a real source edit pays for a rebuild.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

/** Every app under `apps/`, discovered rather than listed: a new iframe should
 *  not also need an edit here to be served correctly in dev. */
function appDirs(root) {
  const appsRoot = path.join(root, 'agent-service', 'app', 'mcp', 'apps');
  if (!fs.existsSync(appsRoot)) return { appsRoot, apps: [] };
  const apps = fs
    .readdirSync(appsRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('_') && e.name !== 'node_modules')
    .filter((e) => fs.existsSync(path.join(appsRoot, e.name, 'package.json')))
    .map((e) => e.name)
    .sort();
  return { appsRoot, apps };
}

/** Newest mtime under a path, skipping the build output and its deps. */
function newestMtime(target, newest = 0) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return newest;
  }
  if (!stat.isDirectory()) return Math.max(newest, stat.mtimeMs);

  const base = path.basename(target);
  if (base === 'node_modules' || base === 'dist') return newest;

  for (const entry of fs.readdirSync(target)) {
    newest = newestMtime(path.join(target, entry), newest);
  }
  return newest;
}

/**
 * True when `dist/mcp-app.html` is older than any input that feeds it.
 *
 * `_shared/` counts: it holds post-card, ui-bridge and the design tokens, so a
 * token edit changes every bundle while touching none of their own files.
 * That is exactly the edit whose staleness is hardest to notice.
 */
function isStale(appsRoot, app) {
  const dist = path.join(appsRoot, app, 'dist', 'mcp-app.html');
  if (!fs.existsSync(dist)) return true;
  const built = fs.statSync(dist).mtimeMs;
  const sources = Math.max(
    newestMtime(path.join(appsRoot, app)),
    newestMtime(path.join(appsRoot, '_shared'))
  );
  return sources > built;
}

/**
 * Build every stale iframe. Returns a summary the caller can print.
 *
 * A build failure warns and moves on rather than taking `dev:full` down with
 * it: the other four apps, Next, ngrok and the Stripe listener are all still
 * worth having. The warning has to be loud, though — a failed build leaves the
 * PREVIOUS bundle in place, which is the silent-stale state this whole module
 * exists to end.
 */
function buildMcpApps({ root, log = console.log, warn = console.warn } = {}) {
  const { appsRoot, apps } = appDirs(root);
  if (apps.length === 0) return { built: [], skipped: [], failed: [] };

  const built = [];
  const skipped = [];
  const failed = [];

  for (const app of apps) {
    const cwd = path.join(appsRoot, app);
    if (!isStale(appsRoot, app)) {
      skipped.push(app);
      continue;
    }
    try {
      if (!fs.existsSync(path.join(cwd, 'node_modules'))) {
        log(`   ${app}: installing deps (first build)…`);
        execFileSync('npm', ['ci', '--prefer-offline', '--no-audit', '--fund=false'], {
          cwd,
          stdio: 'inherit',
        });
      }
      execFileSync('npm', ['run', 'build'], { cwd, stdio: 'pipe' });
      built.push(app);
    } catch (err) {
      failed.push(app);
      const detail = firstUsefulLines(
        err.stderr?.toString() || err.stdout?.toString() || err.message
      );
      warn(
        [
          '',
          `  ⚠️  MCP app "${app}" failed to build. The agent will serve the`,
          '     PREVIOUS bundle for it, which may be an older design.',
          '',
          detail.split('\n').map((l) => `     ${l}`).join('\n'),
          '',
        ].join('\n')
      );
    }
  }

  return { built, skipped, failed };
}

/**
 * The part of a Vite failure a person acts on: the message and its code frame,
 * stopping at the JS stack. Printed in full it is ~30 lines of rolldown
 * internals per broken app, which in a `concurrently` pane interleaved with
 * four other processes buries the one line that names the file.
 */
function firstUsefulLines(raw, limit = 14) {
  const lines = raw.split('\n');
  const stackAt = lines.findIndex((l) => /^\s*at /.test(l));
  const useful = stackAt === -1 ? lines : lines.slice(0, stackAt);
  const trimmed = useful.map((l) => l.trimEnd()).filter((l, i, a) => l || a[i + 1]);
  return trimmed.slice(0, limit).join('\n').trim();
}

/** One line, so a warm start says nothing interesting and a cold one explains
 *  the pause it just cost. */
function describe({ built, skipped, failed }) {
  const parts = [];
  if (built.length) parts.push(`built ${built.join(', ')}`);
  if (skipped.length) parts.push(`${skipped.length} up to date`);
  if (failed.length) parts.push(`${failed.length} FAILED`);
  return parts.join(' · ');
}

module.exports = { buildMcpApps, describe, appDirs, isStale };
