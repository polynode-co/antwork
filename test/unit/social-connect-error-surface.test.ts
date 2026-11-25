import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

/**
 * An OAuth callback's error must reach a page that renders it, as a code the UI
 * can translate.
 *
 * Two faults made every social-connect failure silent, and they compounded:
 *
 *  - The callbacks redirected errors to `/workspace/:id/analytics`, while
 *    `SocialsTab` — the only component in the workspace that reads `?error=` —
 *    is mounted on `/connections`. Success already went to `/connections`; only
 *    the error paths pointed at the old landing page. So no connection failure
 *    has ever produced a toast, and the ~15 translated cases in that switch were
 *    unreachable.
 *  - The plan-limit refusal was passed as English prose and matched in the UI by
 *    substring ("social account limit"), so it could not be translated without
 *    breaking the match.
 *
 * Seen once: a Spanish free user sat at the free plan's account limit
 * and had already abandoned one connection attempt. The next refusal would have
 * dropped them on Analytics with nothing rendered.
 */

const CALLBACK_DIR = 'src/app/api/socials'
const SOCIALS_TAB = readFileSync(
  join(process.cwd(), 'src/components/workspace/socials-tab.tsx'),
  'utf8'
)

function callbackSources(): Array<{ platform: string; source: string }> {
  return readdirSync(join(process.cwd(), CALLBACK_DIR), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({
      platform: e.name,
      path: join(process.cwd(), CALLBACK_DIR, e.name, 'callback/route.ts'),
    }))
    .filter(({ path }) => {
      try {
        readFileSync(path)
        return true
      } catch {
        return false
      }
    })
    .map(({ platform, path }) => ({ platform, source: readFileSync(path, 'utf8') }))
}

describe('social connect error surface', () => {
  const callbacks = callbackSources()

  it('finds every platform callback', () => {
    // Guards the glob itself: if this drops to zero the suite would pass vacuously.
    expect(callbacks.length).toBeGreaterThanOrEqual(8)
  })

  it.each(callbackSources().map((c) => [c.platform, c.source]))(
    '%s sends errors to a page that reads them',
    (_platform, source) => {
      expect(source).not.toMatch(/\/analytics\?error=/)
    }
  )

  it.each(
    callbackSources()
      .filter((c) => c.source.includes('checkSocialAccountLimit'))
      .map((c) => [c.platform, c.source])
  )('%s refuses over the plan limit with a translatable code', (_platform, source) => {
    // There are two refusals now — the plan limit and the self-serve ceiling —
    // and they must say different things, so the code comes off the error
    // rather than being written at each call site. Either shape satisfies the
    // thing this guards: a stable code, never prose. youtube/callback refuses
    // nothing itself: past the limit it hands the channel to the picker, whose
    // select route answers the code (#3330).
    const refusesWithCode =
      /error=(social_account_limit_reached|\$\{accountLimitErrorCode\([\w]+\)\}|\$\{[\w]+\.code\})/.test(source)
    const handsToPicker = /connections\?select=youtube&sessionId=/.test(source)
    expect(refusesWithCode || handsToPicker).toBe(true)
    // The thrown prose must not be forwarded as the code.
    expect(source).not.toMatch(/error=\$\{encodeURIComponent\(errorMessage\)\}/)
  })

  it('handles that code in the UI instead of sniffing English prose', () => {
    expect(SOCIALS_TAB).toContain("case 'social_account_limit_reached':")
    expect(SOCIALS_TAB).toContain("tErrorToasts('socialAccountLimitReached')")
    // The ceiling refusal has nowhere to upgrade to, so it must not reuse the
    // upgrade copy.
    expect(SOCIALS_TAB).toContain("case 'social_account_ceiling_reached':")
    expect(SOCIALS_TAB).toContain("tErrorToasts('socialAccountCeilingReached'")
    expect(SOCIALS_TAB.toLowerCase()).not.toContain("includes('social account limit')")
    expect(SOCIALS_TAB.toLowerCase()).not.toContain("includes('limit reached')")
  })

  it('never forwards raw server prose to the user', () => {
    // The old `decodedError.length > 50` passthrough is how untranslated text
    // reached the toast.
    expect(SOCIALS_TAB).not.toMatch(/decodedError\.length\s*>\s*50/)
  })

  it('routes every account-creating path through the one helper', () => {
    // Three implementations of this rule used to exist, plus two paths with
    // none. The copies in facebook/callback, facebook/select, linkedin/select
    // and youtube/select read `userData?.plan || 'pro'` and so failed OPEN —
    // a missing user doc granted unlimited accounts. linkedin/callback and
    // youtube/callback checked nothing at all on the single-account onboarding
    // auto-connect.
    const creators = readdirSync(join(process.cwd(), CALLBACK_DIR), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .flatMap((e) => ['callback', 'select'].map((kind) => ({
        name: `${e.name}/${kind}`,
        path: join(process.cwd(), CALLBACK_DIR, e.name, kind, 'route.ts'),
      })))
      .map((r) => {
        try {
          return { ...r, source: readFileSync(r.path, 'utf8') }
        } catch {
          return null
        }
      })
      .filter((r): r is { name: string; path: string; source: string } => r !== null)
      .filter((r) => r.source.includes("collection('social_accounts')"))

    expect(creators.length).toBeGreaterThanOrEqual(11)

    for (const { name, source } of creators) {
      expect(`${name}: ${source.includes('checkSocialAccountLimit')}`).toBe(`${name}: true`)
      // No hand-rolled copy may return.
      expect(`${name}: ${source.includes('getPlanLimits')}`).toBe(`${name}: false`)
      expect(`${name}: ${/plan\s+as\s+PlanType\)\s*\|\|\s*'pro'/.test(source)}`).toBe(`${name}: false`)
    }
  })

  it('ships the message in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(
        readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8')
      )
      const value = messages.socials.toasts.errors.socialAccountLimitReached
      expect(typeof value).toBe('string')
      expect(value.length).toBeGreaterThan(0)
    }
  })
})
