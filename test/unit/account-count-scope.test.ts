import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'

/**
 * The connections page shows two account counts that answer different
 * questions, and they are allowed to disagree:
 *
 *   the list      — accounts in THIS workspace
 *   the strip     — accounts across ALL the owner's workspaces, which is what
 *                   Stripe bills on
 *
 * They shipped looking like one number. The header over the list printed the
 * owner-wide total, so a user whose accounts lived in another workspace read
 * "6 connected" directly above "No social accounts connected yet".
 */

const TAB = readFileSync(
  join(process.cwd(), 'src/components/workspace/socials-tab.tsx'),
  'utf8'
)
const BILLING_BAR = readFileSync(
  join(process.cwd(), 'src/components/connections/account-billing-bar.tsx'),
  'utf8'
)
const PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx'),
  'utf8'
)

describe('each account count says which set it counts', () => {
  it('the list header counts the list, not the billing total', () => {
    // `accounts` is the workspace-scoped query; `connectedCount` is the
    // owner-wide one. The header renders directly above `accounts`.
    expect(TAB).toContain("tSection('inWorkspace', { count: accounts.length })")
    expect(TAB).not.toContain("tSection('overAllowance'")
    expect(TAB).not.toContain("tSection('withinAllowance'")
  })

  it('the billing strip names its scope when there is more than one workspace', () => {
    expect(BILLING_BAR).toContain('workspaceCount > 1')
    expect(BILLING_BAR).toContain("t('acrossWorkspaces'")
    expect(PAGE).toContain('workspaceCount={workspaces.length}')
  })

  it('both keys exist in the messages the components ask for', () => {
    expect(en.socials.sections.inWorkspace).toContain('this workspace')
    expect(en.connections.billing.acrossWorkspaces).toContain('workspaces')
  })
})

describe('the strip does not offer a jump to something already on screen', () => {
  it('only renders the add button when the picker is out of view', () => {
    // `onAdd` scrolls to `#add-account`, which is the picker at the top of the
    // same card the strip is the footer of. On a desktop viewport both are
    // visible at once, and the click did nothing observable.
    expect(PAGE).toContain('IntersectionObserver')
    expect(PAGE).toContain("document.getElementById('add-account')")
    expect(PAGE).toContain('onAdd={pickerVisible ? undefined : goToPicker}')
    expect(BILLING_BAR).toContain('{onAdd && (')
  })

  it('watches for the picker only once the page is past its loading screen', () => {
    // The page returns a spinner until the workspace lands, so neither the
    // observed element nor the scrollport exists on first mount. An empty dep
    // array would observe nothing, forever.
    expect(PAGE).toContain('}, [loading, currentWorkspace])')
  })
})
