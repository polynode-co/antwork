/**
 * #3486: the signed-in layout returned a bare fragment until the workspace
 * loaded and the chrome after, so React remounted every page on a full load.
 * On /setup/first-account the first, invisible mount consumed the pending
 * connect, so "<platform> didn't finish connecting" (and the Instagram account
 * check) never showed, and the step view fired twice.
 */
let mockWorkspace: { id: string } | null = null
let mockPathname = '/setup/first-account'
jest.mock('@/contexts/workspace-context', () => ({
  useWorkspace: () => ({ currentWorkspace: mockWorkspace }),
  WorkspaceProvider: () => null,
}))
jest.mock('@/hooks/use-safe-pathname', () => ({ useSafePathname: () => mockPathname }))
jest.mock('@/components/auth/auth-guard', () => ({ AuthGuard: () => null }))
jest.mock('@/contexts/background-jobs-context', () => ({ BackgroundJobsProvider: () => null }))
jest.mock('@/components/ui/background-jobs-tracker', () => ({ BackgroundJobsTracker: () => null }))
jest.mock('@/components/ui/tooltip', () => ({ TooltipProvider: () => null }))
jest.mock('@/components/promo/black-friday', () => ({ BlackFridayAppStrip: () => null }))
jest.mock('@/components/promo/holiday', () => ({ HolidayAppStrip: () => null }))

import React from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AppLayoutInner } from '@/components/layout/app-layout-client'

const PAGE = <main data-page />

/** The element types and child slots from the layout's root down to the page. */
function pathToPage(node: React.ReactNode): string[] | null {
  if (node === PAGE) return []
  if (!React.isValidElement(node)) return null
  const kids = (node.props as { children?: React.ReactNode }).children
  const list = Array.isArray(kids) ? kids : [kids]
  for (let i = 0; i < list.length; i++) {
    const rest = pathToPage(list[i])
    if (rest) {
      const type = typeof node.type === 'string' ? node.type : (node.type as { name?: string }).name ?? String(node.type)
      return [`${type}[${Array.isArray(kids) ? i : 'only'}]`, ...rest]
    }
  }
  return null
}

function render(workspace: { id: string } | null, pathname: string) {
  mockWorkspace = workspace
  mockPathname = pathname
  return AppLayoutInner({ children: PAGE })
}

describe('the signed-in layout keeps the page mounted when the workspace arrives', () => {
  it.each(['/setup/first-account', '/workspace/w1/home', '/billing', '/home', '/workspace/new'])(
    '%s sits at the same place with and without a workspace',
    (pathname) => {
      const before = pathToPage(render(null, pathname))
      const after = pathToPage(render({ id: 'w1' }, pathname))
      expect(before).not.toBeNull()
      expect(after).toEqual(before)
    }
  )

  it('still shows the chrome only with a workspace', () => {
    const without = JSON.stringify(render(null, '/workspace/w1/home'))
    const withWs = JSON.stringify(render({ id: 'w1' }, '/workspace/w1/home'))
    expect(without).toContain('"className":"contents"')
    expect(withWs).toContain('bg-shell')
    expect(withWs).not.toContain('"className":"contents"')
  })
})

describe('the first-account step waits for the workspace', () => {
  const step = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/setup/first-account/page.tsx'), 'utf8')

  it('reads the pending connect only once the step is on screen', () => {
    expect(step).toContain('const hasWorkspace = !!currentWorkspace')
    expect(step).toMatch(/if \(!hasWorkspace \|\| abandonCheckedRef\.current\) return\s+abandonCheckedRef\.current = true/)
    expect(step).toContain('}, [hasWorkspace, connected, selectParam, searchParams])')
  })

  it('counts a view only once the step is on screen', () => {
    expect(step).toMatch(/useEffect\(\(\) => \{\s+if \(!hasWorkspace\) return\s+const key = connected \?\? 'pick'/)
    expect(step).toContain('}, [hasWorkspace, client, connected])')
  })
})
