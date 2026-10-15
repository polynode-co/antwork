import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { appDirs, isStale } = require('../../scripts/lib/mcp-apps')

/**
 * The staleness check that decides whether `dev:full` rebuilds an iframe.
 *
 * This exists because of the failure it prevents: `dist/` is gitignored and
 * only the Docker build ever produced it, so a local agent served whatever
 * that machine last built. One checkout was 18 days behind, still rendering a
 * component that had been deleted, with nothing anywhere reporting a problem.
 *
 * Both directions matter. Too eager and every `dev:full` pays a rebuild it
 * doesn't need; too lazy and we are back to silently serving last month.
 */

const HOUR = 3_600_000

function scaffold() {
  const root = mkdtempSync(join(tmpdir(), 'mcp-apps-'))
  const appsRoot = join(root, 'agent-service', 'app', 'mcp', 'apps')
  mkdirSync(join(appsRoot, '_shared'), { recursive: true })
  writeFileSync(join(appsRoot, '_shared', 'design-tokens.css'), ':root{}')

  for (const app of ['calendar', 'media-gallery']) {
    mkdirSync(join(appsRoot, app, 'src'), { recursive: true })
    mkdirSync(join(appsRoot, app, 'dist'), { recursive: true })
    mkdirSync(join(appsRoot, app, 'node_modules', 'vite'), { recursive: true })
    writeFileSync(join(appsRoot, app, 'package.json'), '{}')
    writeFileSync(join(appsRoot, app, 'src', 'mcp-app.ts'), '// src')
    writeFileSync(join(appsRoot, app, 'dist', 'mcp-app.html'), '<html></html>')
    writeFileSync(join(appsRoot, app, 'node_modules', 'vite', 'index.js'), '// dep')
  }
  return { root, appsRoot }
}

/** Stamp a path at `now + offsetMs`, so "built after" / "edited after" is exact. */
function stamp(path: string, offsetMs: number) {
  const t = new Date(Date.now() + offsetMs)
  utimesSync(path, t, t)
}

/** Everything built an hour ago; every source two hours ago. */
function settle(appsRoot: string) {
  stamp(join(appsRoot, '_shared', 'design-tokens.css'), -2 * HOUR)
  for (const app of ['calendar', 'media-gallery']) {
    stamp(join(appsRoot, app, 'src', 'mcp-app.ts'), -2 * HOUR)
    stamp(join(appsRoot, app, 'package.json'), -2 * HOUR)
    stamp(join(appsRoot, app, 'src'), -2 * HOUR)
    stamp(join(appsRoot, app, 'node_modules', 'vite', 'index.js'), -2 * HOUR)
    stamp(join(appsRoot, app), -2 * HOUR)
    stamp(join(appsRoot, app, 'dist', 'mcp-app.html'), -HOUR)
  }
}

describe('mcp-app staleness', () => {
  let root: string
  let appsRoot: string

  beforeEach(() => {
    ;({ root, appsRoot } = scaffold())
    settle(appsRoot)
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('finds every app with a package.json, and skips _shared', () => {
    // Discovered rather than listed, so a new iframe is served correctly in dev
    // without also needing an edit to the build script.
    expect(appDirs(root).apps).toEqual(['calendar', 'media-gallery'])
  })

  it('is not stale when the bundle is newer than its sources', () => {
    expect(isStale(appsRoot, 'calendar')).toBe(false)
  })

  it('is stale when the bundle is missing entirely', () => {
    rmSync(join(appsRoot, 'calendar', 'dist', 'mcp-app.html'))
    expect(isStale(appsRoot, 'calendar')).toBe(true)
  })

  it('is stale after its own source changes', () => {
    stamp(join(appsRoot, 'calendar', 'src', 'mcp-app.ts'), 0)
    expect(isStale(appsRoot, 'calendar')).toBe(true)
    expect(isStale(appsRoot, 'media-gallery')).toBe(false)
  })

  it('is stale for EVERY app after a _shared change', () => {
    // The case that motivated the check. `_shared` holds post-card, ui-bridge
    // and the design tokens, so a token edit changes every bundle while
    // touching none of their own files — the staleness hardest to notice.
    stamp(join(appsRoot, '_shared', 'design-tokens.css'), 0)
    expect(isStale(appsRoot, 'calendar')).toBe(true)
    expect(isStale(appsRoot, 'media-gallery')).toBe(true)
  })

  it('ignores node_modules churn', () => {
    // `npm ci` rewrites the whole tree. Counting it would make every install
    // force a rebuild of every app for no reason.
    stamp(join(appsRoot, 'calendar', 'node_modules', 'vite', 'index.js'), 0)
    expect(isStale(appsRoot, 'calendar')).toBe(false)
  })

  it('does not count its own output as an input', () => {
    // Otherwise the first build makes dist the newest thing under the app dir
    // and every subsequent check reports stale forever.
    stamp(join(appsRoot, 'calendar', 'dist', 'mcp-app.html'), 0)
    expect(isStale(appsRoot, 'calendar')).toBe(false)
  })

  it('is stale after a config change outside src', () => {
    // vite.config.ts / tsconfig.json / mcp-app.html all change the output.
    stamp(join(appsRoot, 'calendar', 'package.json'), 0)
    expect(isStale(appsRoot, 'calendar')).toBe(true)
  })

  it('reports no apps for a tree that has none', () => {
    const empty = mkdtempSync(join(tmpdir(), 'mcp-empty-'))
    expect(appDirs(empty).apps).toEqual([])
    rmSync(empty, { recursive: true, force: true })
  })
})
