import { readFileSync, readdirSync, existsSync } from 'fs'
import { join } from 'path'

/**
 * Every way a social connect ends must be (a) counted and (b) explained.
 *
 * Source-text guards, like `social-connect-coverage.test.ts`, because the bugs
 * are absences. Before this, a Facebook connect could start and then neither
 * connect nor fail, and repeated YouTube attempts emitted no
 * `social_connect_failed`. The branches that
 * ended those attempts were bare `NextResponse.redirect(...?error=...)` lines
 * — a toast for the user, nothing for us — and five of eight callbacks answered
 * the consent screen's Cancel that way.
 */

const SOCIALS_DIR = join(process.cwd(), 'src/app/api/socials')
const SOCIALS_TAB = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')

const PLATFORMS = readdirSync(SOCIALS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(SOCIALS_DIR, d.name, 'callback/route.ts')))
  .map((d) => d.name)

function callback(platform: string): string {
  return readFileSync(join(SOCIALS_DIR, platform, 'callback/route.ts'), 'utf8')
}

/** Every route under api/socials plus the lib helpers they redirect through. */
function allConnectSources(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name === 'route.ts') out.push(readFileSync(p, 'utf8'))
    }
  }
  walk(SOCIALS_DIR)
  const lib = join(process.cwd(), 'src/lib/socials')
  for (const f of readdirSync(lib)) if (f.endsWith('.ts')) out.push(readFileSync(join(lib, f), 'utf8'))
  return out
}

/**
 * Codes that end a connect before a user can be identified — no `state`, or a
 * `state` without ids. `captureSocialConnectFailed` deliberately skips these:
 * an event that cannot be joined to a person answers nothing.
 */
const PRE_STATE_CODES = new Set([
  'missing_parameters',
  'invalid_state',
  'threads_auth_invalid',
  // instagram and facebook reuse their auth-failed code for the no-code/no-state branch
  'instagram_auth_failed',
  'facebook_auth_failed',
])

describe('social connect outcomes', () => {
  it('finds all eight callbacks', () => {
    expect(PLATFORMS.length).toBeGreaterThanOrEqual(8)
  })

  // Bluesky has no provider screen to come back from: its "callback" is our own
  // app-password form's submit, which answers JSON codes and counts each one
  // through `captureSocialConnectFailed` (see the test below it).
  // Discord's and Telegram's are the same shape: our own webhook-URL and
  // channel forms.
  const FORM_PLATFORMS = ['bluesky', 'discord', 'telegram']
  const OAUTH_PLATFORMS = PLATFORMS.filter((p) => !FORM_PLATFORMS.includes(p))

  it.each(FORM_PLATFORMS)('%s counts every refusal it answers', (platform) => {
    const source = callback(platform)
    // Telegram also passes the refused input's shape (never its text).
    expect(source).toMatch(
      new RegExp(`captureSocialConnectFailed\\(\\{ userId, workspaceId, platform: '${platform}', reason: code(, inputShape)? \\}\\)`),
    )
    // Every refusal after the state is verified goes through `fail`, which counts it.
    const afterState = source.slice(source.indexOf('const fail = async'))
    expect(afterState).not.toMatch(/return refuse\('(?!connection_failed)/)
  })

  it.each(OAUTH_PLATFORMS)("%s answers the provider's error branch through respondToProviderError", (platform) => {
    // So a Cancel is `user_denied` with a gentle message, never a bare
    // redirect and never "Failed to connect".
    expect(callback(platform)).toContain('respondToProviderError({')
  })

  it.each(PLATFORMS)('%s has no uncounted error redirect once the user is known', (platform) => {
    const source = callback(platform)
    const bare = [...source.matchAll(/NextResponse\.redirect\(\s*`[^`]*[?&]error=([^`&]+)`/g)]
      .map((m) => m[1])
      // Dynamic codes are the plan-limit refusals, each preceded by its own
      // explicit `captureSocialConnectFailed({ reason: 'account_limit_reached' })`.
      .filter((code) => !code.startsWith('${'))
      .filter((code) => !PRE_STATE_CODES.has(code))
      // A failed checkout is reported by `resolveSelectionBilling` itself.
      .filter((code) => code !== 'account_billing_unavailable')
    expect(bare).toEqual([])
  })

  it('every error code a connect can end on has a message on Connections', () => {
    const emitted = new Set<string>()
    for (const source of allConnectSources()) {
      for (const m of source.matchAll(/[?&]error=([a-z_]+)/g)) emitted.add(m[1])
      // Codes handed to the redirect helpers. Only those: a bare `code:` also
      // appears in the select routes' JSON bodies, which the picker renders.
      for (const m of source.matchAll(/respondToConnectFailure\(\{[^}]*\bcode: '([a-z_]+)'/g)) emitted.add(m[1])
      for (const m of source.matchAll(/\bfailureCode: '([a-z_]+)'/g)) emitted.add(m[1])
      for (const m of source.matchAll(/\? '([a-z_]+_(?:failed|scope|role))'/g)) emitted.add(m[1])
    }
    // What `respondToProviderError` sends for a decline.
    emitted.add('connect_cancelled')
    // Sanity: the scan is finding the codes, not passing vacuously.
    expect(emitted.size).toBeGreaterThan(20)

    const unhandled = [...emitted].filter((code) => !SOCIALS_TAB.includes(`case '${code}':`))
    // Anything here falls to "An error occurred while connecting your account",
    // which says nothing about what happened or what to do.
    expect(unhandled).toEqual([])
  })

  it('/home forwards OAuth errors to Connections instead of keeping its own copy', () => {
    const home = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/home/page.tsx'), 'utf8')
    // Its English-only switch had drifted: `account_limit_reached`, which every
    // connect route's pre-check sends there, read "Connection failed".
    expect(home).not.toContain("error === 'linkedin_auth_failed'")
    expect(home).toContain("forward.set('error', forwardedError)")
  })

  it('the picker is restored from the held value, not only the URL', () => {
    const page = readFileSync(
      join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx'),
      'utf8'
    )
    expect(page).toContain('holdPendingPicker(selectParam, sessionIdParam)')
    expect(page).toContain('readPendingPicker()')
    // Hold BEFORE the strip, or a remount between them loses it. The last
    // strip is the opening path's; an earlier one drops a spent session.
    expect(page.indexOf('holdPendingPicker(')).toBeLessThan(page.lastIndexOf('clearPickerParams()\n'))
    expect(page).toContain('isPickerSessionSpent(sessionIdParam)')
  })

  it('marks a connect as started before leaving for the provider', () => {
    const marks = SOCIALS_TAB.match(/markConnectStarted\(platform\);\n\s*window\.location\.href/g) ?? []
    // The connect button and the reconnect flow.
    expect(marks.length).toBe(2)
  })
})
