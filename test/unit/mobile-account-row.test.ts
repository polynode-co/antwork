/**
 * The phone More sheet's Account row is one trigger: a tap anywhere on it,
 * label included, opens the account menu, not only the avatar at its end.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('mobile More sheet account row', () => {
  const nav = read('src/components/navigation/mobile-nav.tsx')
  const menu = read('src/components/navigation/user-menu.tsx')

  it('renders the row through the menu trigger, with the label inside it', () => {
    expect(nav).toContain(`<UserMenu variant="sheet" label={t('account')} />`)
    // The old layout put the label beside a bare avatar trigger.
    expect(nav).not.toMatch(/\{t\('account'\)\}<\/span>\s*<UserMenu \/>/)
  })

  it('makes the sheet variant a full-width button that holds the label', () => {
    const sheet = menu.slice(menu.indexOf('isSheet ? ('), menu.indexOf(') : (', menu.indexOf('isSheet ? (')))
    expect(sheet).toContain('<button')
    expect(sheet).toContain('w-full')
    expect(sheet).toContain('{label}')
  })
})
