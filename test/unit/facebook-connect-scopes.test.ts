import { readFileSync } from 'fs'
import { join } from 'path'
import { facebookConnectScopes } from '@/lib/socials/facebook-scopes'

/**
 * `read_insights` is asked only of listed accounts: asking a user without a role on
 * the Meta app for it stops them at Facebook's dialog.
 * Only allow-listed accounts (the founder, and the test account review-account@example.test)
 * may be asked for it.
 */
describe('Facebook connect scopes', () => {
  const PAGE_SCOPES = ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement']

  it('asks a regular user only for the approved page scopes', () => {
    expect(facebookConnectScopes({ userId: 'someExternalUser', businessAccess: false })).toEqual(PAGE_SCOPES)
  })

  it('still asks the test account for read_insights', () => {
    expect(
      facebookConnectScopes({ userId: 'RedactedUid03000000000000000', businessAccess: false }),
    ).toContain('read_insights')
  })

  it('adds business_management only when escalating, for everyone', () => {
    const scopes = facebookConnectScopes({ userId: 'someExternalUser', businessAccess: true })
    expect(scopes).toContain('business_management')
    expect(scopes).not.toContain('read_insights')
  })

  it('is the only source of the scope list in the connect route', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/socials/facebook/connect/route.ts'), 'utf8')
    expect(route).toContain('facebookConnectScopes(')
    expect(route).not.toMatch(/'read_insights'/)
  })
})
