/**
 * Pressing the nav item of the page on screen (#3314): a press of Home while
 * on Home did nothing, because a link to the current URL does nothing visible.
 * It now scrolls the page up and refreshes its data.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { isCurrentPage } from '@/hooks/use-reselect-page'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('isCurrentPage', () => {
  const home = '/workspace/w1/home'

  it('is the page itself, with or without a locale prefix or trailing slash', () => {
    expect(isCurrentPage('/workspace/w1/home', home)).toBe(true)
    expect(isCurrentPage('/es/workspace/w1/home', home)).toBe(true)
    expect(isCurrentPage('/workspace/w1/home/', home)).toBe(true)
  })

  it('is not a child page, so the item still navigates back to the list', () => {
    expect(isCurrentPage('/workspace/w1/posts/abc', '/workspace/w1/posts')).toBe(false)
  })

  it('is not another page or workspace', () => {
    expect(isCurrentPage('/workspace/w1/posts', home)).toBe(false)
    expect(isCurrentPage('/workspace/w2/home', home)).toBe(false)
    expect(isCurrentPage('/xx/workspace/w12/home', '/workspace/w2/home')).toBe(false)
    expect(isCurrentPage(null, home)).toBe(false)
  })
})

describe('the reselect handler', () => {
  const hook = read('src/hooks/use-reselect-page.ts')

  it('leaves modified clicks to the browser, scrolls up and refreshes the data', () => {
    expect(hook).toMatch(/event\.metaKey \|\| event\.ctrlKey/)
    expect(hook).toContain('event.preventDefault()')
    expect(hook).toContain("scrollTo({ top: 0, behavior: 'smooth' })")
    expect(hook).toContain('void refreshPosts()')
    expect(hook).toContain('router.refresh()')
  })

  it('the page frame marks its scroll container', () => {
    expect(read('src/components/ui/app-page.tsx')).toContain('data-page-scroll=""')
  })

  it('both the sidebar and the mobile tab bar use it on the current item', () => {
    expect(read('src/components/navigation/app-sidebar.tsx')).toContain('onClick={isCurrent ? reselect : undefined}')
    expect(read('src/components/navigation/mobile-nav.tsx')).toContain('onClick={isCurrentPage(pathname, href) ? reselect : undefined}')
  })
})
