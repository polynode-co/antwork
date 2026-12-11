/**
 * Which inline sheet a URL gets (`criticalCssScope`). The server renders a
 * prerendered page under its locale (`/en/automate/…`) while the browser shows
 * `/automate/…`: both must pick the same sheet, or hydration would not find
 * the server's `<style>`.
 */
import { criticalCssScope, scopeCovers } from '@/lib/critical-css-scope'

describe('criticalCssScope', () => {
  it.each([
    '/automate',
    '/automate/claude',
    '/automate/claude/youtube',
    '/en/automate/claude/youtube',
    '/es/automate/chatgpt/linkedin',
    '/es/automate',
    '/automate/zapier',
  ])('%s carries the /automate sheet', (pathname) => {
    expect(criticalCssScope(pathname)).toBe('automate')
  })

  it.each(['/', '/es', '/pricing', '/es/socials/linkedin', '/automated', '/blog/automate-posts', '/fr/automate', '', null, undefined])(
    '%s carries the public sheet',
    (pathname) => {
      expect(criticalCssScope(pathname)).toBe('public')
    }
  )

  it('the public sheet covers every page; the /automate sheet only its own', () => {
    expect(scopeCovers('public', 'automate')).toBe(true)
    expect(scopeCovers('public', 'public')).toBe(true)
    expect(scopeCovers('automate', 'automate')).toBe(true)
    expect(scopeCovers('automate', 'public')).toBe(false)
  })
})
