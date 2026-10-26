import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { FACEBOOK_PAGE_RECOVERY } from '@/lib/socials/facebook-page-recovery'

/**
 * Facebook returning no Pages ends on a recovery panel, not a toast.
 *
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
      /case 'no_facebook_pages':\s*case 'no_facebook_pages_retry_business':\s*setFacebookNoPages\(error\)/
    )
    expect(tab).toContain('<FacebookPageRecovery')
  })

  it('still counts the failure as a product event, stamped with the panel', () => {
    // `redirectWithConnectFailure` emits `social_connect_failed`, never an
    // `$exception`: a user with no Page is not a line of our code to change.
    const branch = callback.slice(callback.indexOf('if (pages.length === 0)'))
    expect(branch.slice(0, 900)).toContain('redirectWithConnectFailure({')
    expect(branch.slice(0, 900)).toContain('recoveryShown: FACEBOOK_PAGE_RECOVERY')
    expect(branch.slice(0, 900)).not.toContain('reportServerError')
  })

  it('tags a retry from the panel, allowlisted', () => {
    expect(connect).toContain("searchParams.get('recovery') === FACEBOOK_PAGE_RECOVERY")
    expect(FACEBOOK_PAGE_RECOVERY).toBe('facebook_page_guide')
  })

  it('retries with business access only', () => {
    // A plain retry re-sends the grant Meta already holds and comes back with
    // the same zero Pages, so it would only loop.
    const panel = read('src/components/socials/facebook-page-recovery.tsx')
    const primary = panel.slice(panel.indexOf("raisedButtonClass('primary'"))
    expect(primary.slice(0, 200)).toContain('onRetry({ businessAccess: true })')
    expect(panel).not.toContain('businessAccess: false')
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
        messages.socials.platforms.facebook.chipNote,
      ]) {
        expect(typeof value).toBe('string')
        expect(value.length).toBeGreaterThan(0)
      }
    }
  })
})
