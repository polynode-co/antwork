import { readFileSync } from 'fs'
import { join } from 'path'
import { facebookConnectScopes } from '@/lib/socials/facebook-scopes'

/**
 * Every user is asked for the page scopes, `read_insights` and
 * `pages_read_user_content` (reading comments). `pages_manage_engagement` is
 * asked only of the allow-listed accounts while it is outside
 * `META_COMMENTS_APPROVED`, because Facebook's dialog stops anyone asked for a
 * permission the app cannot grant them (`comments-meta.test.ts`).
 */
describe('Facebook connect scopes', () => {
  const SCOPES = ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement', 'read_insights', 'pages_read_user_content']

  it('asks every user for the page scopes, read_insights and the comment read scope', () => {
    expect(facebookConnectScopes({ businessAccess: false })).toEqual(SCOPES)
  })

  it('adds business_management only when escalating', () => {
    expect(facebookConnectScopes({ businessAccess: true })).toEqual([...SCOPES, 'business_management'])
  })

  it('is the only source of the scope list for both routes that open the dialog', () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    expect(read('src/lib/socials/facebook-connect-dialog.ts')).toContain('facebookConnectScopes(')
    for (const route of ['connect', 'callback']) {
      const source = read(`src/app/api/socials/facebook/${route}/route.ts`)
      expect(source).toContain('facebookDialogUrl(')
      expect(source).not.toMatch(/'read_insights'/)
    }
  })
})
