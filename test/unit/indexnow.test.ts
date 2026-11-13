import { execFileSync } from 'child_process'
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { itInfra, readInfra } from '../utils/infra'

/**
 * IndexNow: the key that was hosted for nothing, and the deploy wiring.
 *
 * Bing had been reporting "recently published pages were not submitted via
 * IndexNow" against a key file that has been live since it was committed by
 * accident inside an unrelated change. Verification was done; nothing ever
 * submitted a URL. Programmatic pages such as `/automate/[client]/[platform]`
 * are the ones a crawler reaches last.
 */

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

const SCRIPT = read('scripts/indexnow-submit.js')
const BUILD_TF = readInfra('app/build.tf')

describe('the key file', () => {
  it('is a valid IndexNow key: filename and contents match', () => {
    // This is exactly what Bing fetches and compares. If they ever diverge,
    // every submission is rejected and the only symptom is silence.
    const candidates = readdirSync(join(ROOT, 'public')).filter((n) =>
      /^[A-Za-z0-9-]{8,128}\.txt$/.test(n)
    )
    const matching = candidates.filter(
      (name) => read(`public/${name}`).trim() === name.replace(/\.txt$/, '')
    )
    expect(matching).toHaveLength(1)
  })
})

/**
 * A sitemap on disk, shaped like the live one. These tests used to read
 * antwork.io itself, so they failed wherever the site could not be reached and
 * would have failed a deploy's verify step while it was down.
 */
const FIXTURE_URLS = Array.from({ length: 150 }, (_, i) => `https://antwork.io/page-${i}`)

function writeSitemap(dir: string, urls: string[]) {
  const file = join(dir, 'sitemap.xml')
  writeFileSync(
    file,
    `<?xml version="1.0" encoding="UTF-8"?><urlset>${urls
      .map((u) => `<url><loc>${u}</loc></url>`)
      .join('')}</urlset>`
  )
  return file
}

describe('submission behaviour', () => {
  let sitemap: string
  beforeAll(() => {
    sitemap = writeSitemap(mkdtempSync(join(tmpdir(), 'in-sitemap-')), FIXTURE_URLS)
  })

  const run = (args: string[], source = sitemap) =>
    execFileSync('node', [join(ROOT, 'scripts/indexnow-submit.js'), ...args], {
      encoding: 'utf8',
      cwd: ROOT,
      env: { ...process.env, INDEXNOW_SITEMAP: source },
    })

  it('sends nothing when the snapshot is missing', () => {
    // No baseline means new and existing are indistinguishable. Submitting the
    // whole sitemap on that guess is worse than submitting nothing.
    const out = run(['--submit', join(mkdtempSync(join(tmpdir(), 'in-')), 'absent.txt')])
    expect(out).toContain('nothing to compare')
    expect(out).not.toContain('submitted')
  })

  it('sends nothing when a deploy adds no pages', () => {
    // The common case, and the one that matters: re-submitting every unchanged
    // URL on each merge is how a site earns a reputation for crying wolf.
    const dir = mkdtempSync(join(tmpdir(), 'in-'))
    const snapshot = join(dir, 'before.txt')
    run(['--snapshot', snapshot])
    const out = run(['--submit', snapshot, '--dry-run'])
    expect(out).toContain('nothing to submit')
    expect(out).not.toContain('would submit')
  })

  it('refuses a diff too large to be real', () => {
    // A near-empty snapshot means every live URL looks new. That is a broken
    // baseline, not a launch, and submitting on it is the one unrecoverable
    // mistake here.
    const dir = mkdtempSync(join(tmpdir(), 'in-'))
    const snapshot = join(dir, 'stale.txt')
    writeFileSync(snapshot, 'https://antwork.io/only-this-one')
    let output = ''
    try {
      run(['--submit', snapshot, '--dry-run'])
    } catch (error) {
      output = String((error as { stderr?: string }).stderr ?? '')
    }
    expect(output).toContain('sanity limit')
    expect(output).not.toContain('would submit')
  })

  it('sizes that limit against the sitemap, not a fixed count', () => {
    // A fixed count can be larger than the whole site, so a stale snapshot
    // would submit every URL and pass.
    expect(SCRIPT).toContain('const sanityLimit = (liveCount)')
    expect(SCRIPT).toContain('Math.floor(liveCount / 2)')
  })

  it('only ever submits URLs on our own origin', () => {
    expect(SCRIPT).toContain('url.startsWith(`${ORIGIN}/`)')
  })

  it('cannot fail a deploy', () => {
    // The pages are live either way; IndexNow only changes how soon Bing hears.
    const tail = SCRIPT.slice(SCRIPT.indexOf('main().catch'))
    expect(tail).toContain('process.exit(0)')
  })

  itInfra('backfills the pages the diff can never reach', () => {
    // The diff's blind spot is its own first run: every URL already live then
    // is in the baseline forever, so nothing submits it. A dry run must offer to
    // send the whole sitemap, not a diff of it.
    const out = run(['--backfill', '--dry-run'])
    expect(out).toMatch(/would backfill \d+ URL\(s\)/)
    const count = Number(/would backfill (\d+) URL/.exec(out)?.[1])
    expect(count).toBeGreaterThan(100)
  })

  itInfra('keeps the backfill out of the deploy', () => {
    // A full submission is correct exactly once. On a schedule it is the
    // crying-wolf behaviour the diff exists to avoid.
    expect(BUILD_TF).not.toContain('--backfill')
  })

  it('reports a failed backfill, since no deploy retries it', () => {
    const tail = SCRIPT.slice(SCRIPT.indexOf('main().catch'))
    expect(tail).toContain("--backfill")
    expect(tail).toContain('process.exit(1)')
  })

  itInfra('follows a sitemap index if next-sitemap ever splits the file', () => {
    // Flat today, an index past next-sitemap's per-file limit. Handling only
    // the flat case would turn this into a silent no-op the day it splits.
    const dir = mkdtempSync(join(tmpdir(), 'in-index-'))
    const halves = [FIXTURE_URLS.slice(0, 75), FIXTURE_URLS.slice(75)].map((urls, i) => {
      const child = mkdtempSync(join(dir, `part-${i}-`))
      return writeSitemap(child, urls)
    })
    const index = join(dir, 'index.xml')
    writeFileSync(
      index,
      `<sitemapindex>${halves.map((h) => `<sitemap><loc>${h}</loc></sitemap>`).join('')}</sitemapindex>`
    )
    const out = run(['--backfill', '--dry-run'], index)
    expect(out).toContain(`would backfill ${FIXTURE_URLS.length} URL(s)`)
  })

  itInfra('reads the live sitemap unless told otherwise', () => {
    // The override exists for these tests. The deploy sets nothing, so it must
    // still read antwork.io.
    expect(SCRIPT).toContain('process.env.INDEXNOW_SITEMAP || `${ORIGIN}/sitemap.xml`')
    expect(BUILD_TF).not.toContain('INDEXNOW_SITEMAP')
  })
})

describe('deploy wiring', () => {
  itInfra('snapshots before the deploy and submits after it', () => {
    expect(BUILD_TF).toContain('id         = "indexnow-snapshot"')
    expect(BUILD_TF).toContain('id         = "indexnow-submit"')

    // Ordering is the whole design. The snapshot has to see the OLD site, and
    // the submit has to run once the URLs resolve — a 404 on a submitted URL is
    // worse than never submitting it.
    const snapshot = BUILD_TF.slice(BUILD_TF.indexOf('"indexnow-snapshot"'))
    expect(snapshot.slice(0, 300)).toContain('wait_for   = ["-"]')
    const submit = BUILD_TF.slice(BUILD_TF.indexOf('"indexnow-submit"'))
    expect(submit.slice(0, 300)).toContain('wait_for   = ["update-app"]')
  })

  itInfra('runs in prd only', () => {
    for (const id of ['"indexnow-snapshot"', '"indexnow-submit"']) {
      const before = BUILD_TF.slice(0, BUILD_TF.indexOf(id))
      expect(before.slice(-400)).toContain('var.env == "prd"')
    }
  })

  itInfra('defines every local it references', () => {
    // `terraform validate` does NOT catch an undefined local here — verified
    // against a build.tf that referenced `local.indexnow_snapshot_script`
    // before it existed, and validate returned "Success!". So the check lives
    // here instead.
    const referenced = [...BUILD_TF.matchAll(/local\.([a-z0-9_]+)/g)].map((m) => m[1])
    // A local is a heredoc script or a one-line string
    // (`internal_api_hash_cmd`, 2026-11-02).
    const defined = [...BUILD_TF.matchAll(/^\s{2}([a-z0-9_]+)\s*=\s*(?:<<-EOT|")/gm)].map((m) => m[1])
    for (const name of new Set(referenced)) {
      expect(defined).toContain(name)
    }
  })
})
