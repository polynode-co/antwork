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

describe('the next-account price counts what it bills', () => {
  it('prices off the owner-wide count, not the workspace list', () => {
    // `accounts` is the workspace-scoped query; `connectedCount` is the
    // owner-wide one Stripe bills on. The dialog is fed the owner-wide number.
    expect(TAB).toContain('connectedCount={connectedCount}')
    expect(TAB).toContain('const connectedCount = ownerAccountCount ?? 0')
  })

  it('counts connected networks by THIS workspace, which is the table above them', () => {
    // "Add a network" shows each network's connected count and picks the
    // first unconnected one from the workspace-scoped list, never the
    // owner-wide count.
    expect(TAB).toMatch(/<AddNetworkPanel\s+accounts=\{accounts\}/)
    expect(TAB).toContain('!accounts.some((a) => a.platform === platform)')
  })
})

describe('the sidebar carries no price', () => {
  it('has no allowance meter and no per-account price', () => {
    // A price belongs to the moment an account would cost one, not every page.
    expect(SIDEBAR).not.toContain('UsageCard')
    expect(SIDEBAR).not.toContain('ACCOUNT_PRICE_USD')
  })

  it('has no plan card either: limits and prices live in the limit dialogs and /billing', () => {
    // Removed 2026-10-27: a permanent upgrade card on every page was more than
    // a Free or trial user needs to see.
    expect(SIDEBAR).not.toContain('PlansMeter')
    expect(SIDEBAR).not.toContain('PlanUpgradeDialog')
    expect(SIDEBAR).not.toMatch(/PLAN_COPY_VARS|builderPrice|monthlyUsd/)
  })

  it('badges Connections with the accounts that stopped, across health states', () => {
    // `allAccounts`, not `socialAccounts`: the latter drops the very accounts
    // that need reconnecting.
    expect(SIDEBAR).toContain('allAccounts.filter((a) => healthOf(a) === "broken").length')
  })
})

describe('the owner-wide count is one query, asked once', () => {
  it('reads through the server, which leaves the credentials out', () => {
    // The browser no longer reads `social_accounts`; the documents hold tokens.
    expect(OWNER_COUNT_HOOK).toContain('fetchOwnedAccounts(user, { fresh })')
    expect(OWNER_COUNT_HOOK).not.toContain("collection(db, 'social_accounts')")
  })

  it('counts every active account, including ones needing reconnection', () => {
    // `useSocialAccounts` drops `needs_reconnection` so it cannot be picked as
    // a publish target. Those accounts are still connected and still billed.
    // One filter. Another would be either the workspace scope this fixes or a
    // health filter that undercounts the bill.
    expect(OWNER_COUNT_HOOK).toContain('owned.filter((a) => a.isActive === true).length')
    expect(OWNER_COUNT_HOOK).not.toMatch(/\.tokenHealthStatus/)
  })

  it('is the only owner-wide account query left', () => {
    expect(TAB).toContain('useOwnerAccountCount()')
    expect(TAB).not.toContain('totalAccountCount')
  })
})
