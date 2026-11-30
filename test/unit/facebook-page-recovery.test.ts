import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { FACEBOOK_DECLINE_GUIDE, FACEBOOK_PAGE_RECOVERY } from '@/lib/socials/facebook-page-recovery'

/**
 * Facebook returning no Pages ends on a recovery panel, not a toast.
 *
 * A Facebook connect that returns no Pages cannot finish by retrying.
 * The fix is never "try again": it is create a Page, or reconnect and tick it
 * in Meta's dialog. A twelve-second toast could hold neither the link nor the
 * instruction.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('Facebook no-Pages recovery', () => {
  const tab = read('src/components/workspace/socials-tab.tsx')
  const callback = read('src/app/api/socials/facebook/callback/route.ts')
  const connect = read('src/app/api/socials/facebook/connect/route.ts')

  it('answers both no-Pages codes with the panel', () => {
    expect(tab).toMatch(
      /case 'no_facebook_pages':\s*case 'no_facebook_pages_retry_business':\s*setFacebookRecovery\(error\)/
    )
    expect(tab).toContain('<FacebookPageRecovery')
  })

  it('still counts the failure as a product event, stamped with the panel', () => {
    // `redirectWithConnectFailure` emits `social_connect_failed`, never an
    // `$exception`: a user with no Page is not a line of our code to change.
    // The branch first tries the automatic business leg (facebook-auto-business.test.ts).
    const start = callback.indexOf('if (pages.length === 0)')
    const branch = callback.slice(start, callback.indexOf('// Check account limit before saving', start))
    expect(branch).toContain('continueWithBusinessAccess(request, stateData)')
    expect(branch).toContain('redirectWithConnectFailure({')
    expect(branch).toContain('recoveryShown: FACEBOOK_PAGE_RECOVERY')
    expect(branch).not.toContain('reportServerError')
  })

  it('tags a retry from either panel, allowlisted', () => {
    expect(connect).toContain('const PANEL_RECOVERIES = [FACEBOOK_PAGE_RECOVERY, FACEBOOK_DECLINE_GUIDE] as const')
    expect(connect).toContain("PANEL_RECOVERIES.find((r) => r === searchParams.get('recovery'))")
    expect(FACEBOOK_PAGE_RECOVERY).toBe('facebook_page_guide')
    expect(FACEBOOK_DECLINE_GUIDE).toBe('facebook_decline_guide')
    expect(tab).toContain("recovery: facebookRecovery === 'declined' ? FACEBOOK_DECLINE_GUIDE : FACEBOOK_PAGE_RECOVERY")
  })

  it('answers a Facebook decline with the guide, not the cancelled toast (#3055)', () => {
    // Meta reports a dialog left at its Business portfolio or Page step as a
    // decline, often several times in a row.
    const cancelled = tab.slice(tab.indexOf("case 'connect_cancelled':"), tab.indexOf("case 'connect_expired':"))
    const facebook = cancelled.slice(cancelled.indexOf("=== 'facebook'"))
    expect(facebook).toMatch(/^=== 'facebook'\) \{\s*setFacebookRecovery\('declined'\);\s*break;/)
    const panel = read('src/components/socials/facebook-page-recovery.tsx')
    const declined = panel.slice(panel.indexOf("if (reason === 'declined')"), panel.indexOf("if (reason === 'no_facebook_pages')"))
    for (const key of ['title', 'body', 'step1', 'step2', 'step3', 'noPage', 'retry']) expect(declined).toContain(`t('declined.${key}')`)
    expect(declined).toContain("createPageLink(t('noPage.link')")
  })

  it('retries with business access only', () => {
    // A plain retry re-sends the grant Meta already holds and comes back with
    // the same zero Pages, so it would only loop.
    const panel = read('src/components/socials/facebook-page-recovery.tsx')
    expect(panel.match(/onRetry\(\{ businessAccess: true \}\)/g)?.length).toBe(3)
    expect(panel).not.toContain('businessAccess: false')
  })

  it('leads with making a Page once business access already found none', () => {
    // `no_facebook_pages` repeats on every attempt: another connect cannot
    // help until a Page exists, so it is not the main control.
    const panel = read('src/components/socials/facebook-page-recovery.tsx')
    const stillNone = panel.slice(panel.indexOf("if (reason === 'no_facebook_pages')"), panel.indexOf('return (\n    <ConnectRecoveryPanel', panel.indexOf("if (reason === 'no_facebook_pages')") + 60))
    const primary = stillNone.slice(stillNone.indexOf("raisedButtonClass('primary'") - 60)
    expect(primary.slice(0, 120)).toContain('createPageLink(')
    expect(stillNone).toContain('className={recoverySecondaryClass} onClick={() => onRetry({ businessAccess: true })}')
    for (const step of ['step1', 'step2', 'step3']) expect(stillNone).toContain(`t('stillNone.${step}')`)
  })

  it('records business access on the connect-started event', () => {
    expect(connect).toMatch(/captureSocialConnectStarted\(\{[\s\S]*?businessAccess,/)
    const analytics = read('src/lib/social-connect-analytics.ts')
    expect(analytics).toContain('business_access: true')
  })

  it('states the next account price before the platform login, not only the tooltip', () => {
    // In prd a user went through Facebook's whole login before learning the
    // third account cost money. The strip now stops at NextAccountDialog first.
    const tab = read('src/components/workspace/socials-tab.tsx')
    expect(tab).toContain('setNextAccountPlatform(platform)')
  })

  it('ships the copy in both locales', () => {
    for (const messages of [en, es]) {
      const r = messages.socials.facebookRecovery
      for (const value of [
        r.title,
        r.body,
        r.noPage.title,
        r.noPage.body,
        r.noPage.link,
        r.hasPage.title,
        r.hasPage.body,
        r.business.title,
        r.business.body,
        r.retry,
        r.dismiss,
        r.stillNone.title,
        r.stillNone.body,
        r.stillNone.step1,
        r.stillNone.step2,
        r.stillNone.step3,
        r.stillNone.someoneElse,
        r.stillNone.retry,
        r.declined.title,
        r.declined.body,
        r.declined.step1,
        r.declined.step2,
        r.declined.step3,
        r.declined.noPage,
        r.declined.retry,
        messages.socials.networkGuide.facebook.need,
      ]) {
        expect(typeof value).toBe('string')
        expect(value.length).toBeGreaterThan(0)
      }
    }
  })
})
