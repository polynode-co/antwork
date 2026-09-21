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
const SIDEBAR = readFileSync(
  join(process.cwd(), 'src/components/navigation/app-sidebar.tsx'),
  'utf8'
)
const OWNER_COUNT_HOOK = readFileSync(
  join(process.cwd(), 'src/hooks/use-owner-account-count.ts'),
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
    expect(PAGE).toContain("onAdd={pickerVisible ? undefined : () => goToPicker('billing_strip')}")
    expect(BILLING_BAR).toContain('{onAdd && (')
  })

  it('watches for the picker only once the page is past its loading screen', () => {
    // The page returns a spinner until the workspace lands, so neither the
    // observed element nor the scrollport exists on first mount. An empty dep
    // array would observe nothing, forever.
    expect(PAGE).toContain('}, [loading, currentWorkspace])')
  })
})

/**
 * The sidebar carries the same two counts as the connections page, and got the
 * same thing wrong one component further out: the free-allowance meter was fed
 * the focused workspace's accounts. Five accounts across four workspaces read
 * "1 of 2", and the card's own rule for disappearing once billing starts could
 * never fire, so a paying user was told their third account would add $5.
 */
describe('the sidebar allowance meter counts what it bills', () => {
  it('takes the owner-wide count, not the workspace list', () => {
    expect(SIDEBAR).toContain('<UsageCard accountCount={ownerAccountCount} />')
    expect(SIDEBAR).not.toContain('<UsageCard accountCount={socialAccounts.length} />')
  })

  it('leaves the workspace switcher on the workspace count', () => {
    // "N accounts" under the workspace name labels that workspace. It is the
    // one place here the smaller number is the right answer.
    expect(SIDEBAR).toContain('accountCount={socialAccounts.length}')
  })

  it('prices the next account off what is left, not a fixed position', () => {
    // "A third account adds $5" was printed at every count the card renders
    // at, and is true only at the last of them. On an empty workspace it
    // priced an account two connections away.
    expect(SIDEBAR).toContain('remaining > 0')
    expect(en.sidebar).not.toHaveProperty('nextAccountCost')
    expect(en.sidebar.allowanceLeft).toContain('{remaining')
  })

  it('renders nothing until the count lands', () => {
    // Zero is a real answer, so a null count cannot fall back to a number from
    // a smaller set without reintroducing the bug.
    expect(SIDEBAR).toContain('if (accountCount === null) return null')
  })
})

describe('the owner-wide count is one query, asked once', () => {
  it('counts server-side rather than reading every account', () => {
    expect(OWNER_COUNT_HOOK).toContain('getCountFromServer')
  })

  it('counts every active account, including ones needing reconnection', () => {
    // `useSocialAccounts` drops `needs_reconnection` so it cannot be picked as
    // a publish target. Those accounts are still connected and still billed.
    // Exactly two filters. A third would be either the workspace scope this
    // fixes or a health filter that undercounts the bill.
    expect(OWNER_COUNT_HOOK.match(/where\(/g)).toHaveLength(2)
    expect(OWNER_COUNT_HOOK).toContain("where('ownerId', '==', userId)")
    expect(OWNER_COUNT_HOOK).toContain("where('isActive', '==', true)")
  })

  it('is the only owner-wide account query left', () => {
    expect(TAB).toContain('useOwnerAccountCount()')
    expect(TAB).not.toContain('totalAccountCount')
  })
})
