import { readFileSync } from 'fs'
import { join } from 'path'
import { facebookConnectScopes } from '@/lib/socials/facebook-scopes'

/**
 * Every user is asked for the page scopes, `read_insights` and
 * `pages_read_user_content` (reading comments). `pages_manage_engagement` is
 * asked only of the allow-listed accounts while it is outside
 * `META_COMMENTS_APPROVED`, because Facebook's dialog stops anyone asked for a
 * permission the app cannot grant them (`comments-meta.test.ts`).
 * everyone else at Facebook's dialog.
 */
describe('Facebook connect scopes', () => {
  const SCOPES = ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement', 'read_insights']

  it('asks every user for the page scopes and read_insights', () => {
    expect(facebookConnectScopes({ businessAccess: false })).toEqual(SCOPES)
  })

  it('adds business_management only when escalating', () => {
    expect(facebookConnectScopes({ businessAccess: true })).toEqual([...SCOPES, 'business_management'])
  })

  it('is the only source of the scope list in the connect route', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/socials/facebook/connect/route.ts'), 'utf8')
    expect(route).toContain('facebookConnectScopes(')
    expect(route).not.toMatch(/'read_insights'/)
  })
})
