import fs from 'fs'
import path from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import {
  PLAN_SECTIONS,
  WORKSPACE_SECTIONS,
  YOU_SECTIONS,
  billingSectionRedirect,
  groupOf,
  parseSection,
  settingsHref,
} from '@/lib/settings/sections'
import { billingHref, readBillingFocus, unlockPlanFor } from '@/lib/billing/billing-link'

/**
 * The Settings page (antwork.pen cEn6N / j7zyel / zvOfg) replaced three
 * dialogs. These pin the routing it depends on, the keys it reads through
 * template strings (which `i18n-keys-resolve` cannot see), and that nothing
 * still opens the dialogs it replaced.
 */

const ROOT = process.cwd()
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function resolve(messages: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), messages)
}

describe('settings sections', () => {
  it('reads only the sections it knows', () => {
    expect(parseSection('members')).toBe('members')
    expect(parseSection('profile')).toBe('profile')
    expect(parseSection('billing')).toBe('billing')
    expect(parseSection('plans')).toBeNull()
    expect(parseSection('')).toBeNull()
    expect(parseSection(null)).toBeNull()
  })

  it('splits sections into the two halves of the page', () => {
    for (const s of YOU_SECTIONS) expect(groupOf(s)).toBe('you')
    for (const s of WORKSPACE_SECTIONS) expect(groupOf(s)).toBe('workspace')
    for (const s of PLAN_SECTIONS) expect(groupOf(s)).toBe('plan')
  })

  it('sends /billing to the section with every parameter and the fragment', () => {
    expect(billingSectionRedirect('ws1', '')).toBe('/workspace/ws1/settings?section=billing')
    expect(billingSectionRedirect('ws1', '?plan=agency&reason=all_clients&ref=mcp_x')).toBe(
      '/workspace/ws1/settings?section=billing&plan=agency&reason=all_clients&ref=mcp_x'
    )
    // Back from Stripe checkout, and an AI's credits link.
    expect(billingSectionRedirect('ws1', '?success=pro_started')).toBe('/workspace/ws1/settings?section=billing&success=pro_started')
    expect(billingSectionRedirect('ws1', '?ref=mcp_x_link_credits', '#x-link-credits')).toBe(
      '/workspace/ws1/settings?section=billing&ref=mcp_x_link_credits#x-link-credits'
    )
    // A stray section never wins over billing.
    expect(billingSectionRedirect('ws1', '?section=profile&interval=year')).toBe('/workspace/ws1/settings?section=billing&interval=year')
  })

  it('builds links into a section, with the invite shortcut', () => {
    expect(settingsHref('ws1', 'workspace')).toBe('/workspace/ws1/settings?section=workspace')
    expect(settingsHref('ws1', 'members', { invite: true })).toBe('/workspace/ws1/settings?section=members&invite=1')
  })
})

describe('Plan & billing section links', () => {
  it('reads the plan a deep link names, so the section offers it first', () => {
    const href = billingHref({ plan: 'business', reason: 'storage_limit', workspaceId: 'ws1' })
    const focus = readBillingFocus(new URL(href, 'https://antwork.io').searchParams)
    expect(focus).toEqual({ plan: 'business', reason: 'storage_limit', interval: null })
    const account = { tier: 'free' as const, comped: false, paid: null, trialPlan: null, accountsHeld: 1 }
    expect(unlockPlanFor(focus, account)).toBe('business')
    // A payer is never offered the plan they already have.
    expect(unlockPlanFor(focus, { ...account, tier: 'business', paid: 'business' })).toBeNull()
  })
})

describe('settings messages', () => {
  const dynamicKeys = [
    ...YOU_SECTIONS.map((s) => `settings.page.nav.${s}`),
    'settings.page.nav.members',
    'settings.page.nav.approvals',
    'settings.page.nav.billing',
    'settings.page.nav.invoices',
    ...['paid', 'open', 'void', 'uncollectible'].map((k) => `settings.page.invoices.statusLabel.${k}`),
    ...['publishFailed', 'connectionExpiring', 'approvalDecided', 'marketing'].flatMap((k) => [
      `settings.notifications.${k}.label`,
      `settings.notifications.${k}.hint`,
    ]),
    ...['account', 'workspaces', 'subscription', 'settings'].map((k) => `settings.deleteAccount.confirmItems.${k}`),
    ...['free', 'builder', 'business', 'scale', 'agency', 'comped', 'trial'].map((k) => `plans.page.tier.${k}`),
  ]

  it.each([
    ['en', en],
    ['es', es],
  ])('%s has every key the page reads by template', (_locale, messages) => {
    const missing = dynamicKeys.filter((k) => typeof resolve(messages, k) !== 'string')
    expect(missing).toEqual([])
  })

  it('has no em dash in the new copy', () => {
    for (const messages of [en, es]) {
      expect(JSON.stringify(resolve(messages, 'settings.page'))).not.toContain('—')
    }
  })
})

describe('entry points', () => {
  it('links to the page instead of opening the dialogs it replaced', () => {
    const sidebar = read('src/components/navigation/app-sidebar.tsx')
    const userMenu = read('src/components/navigation/user-menu.tsx')
    // Settings is a sidebar-foot row; the switcher keeps only Invite members.
    expect(sidebar).toContain('href: `/workspace/${wsId}/settings`')
    expect(sidebar).not.toContain(`settingsHref(currentWorkspace.id, "workspace")`)
    expect(sidebar).toContain(`settingsHref(currentWorkspace.id, "members", { invite: true })`)
    // The user menu is who you are (opens Profile) and Sign out, nothing else.
    expect(userMenu).toContain(`settingsHref(currentWorkspace.id, 'profile')`)
    expect(userMenu).not.toContain('reopenCookieSettings')
    expect(userMenu).not.toContain('/billing')
    for (const gone of [
      'src/components/settings/user-settings-modal.tsx',
      'src/components/settings/notifications-panel.tsx',
      'src/components/workspace/workspace-identity-modal.tsx',
      'src/components/billing/plan-billing-page.tsx',
    ]) {
      expect(fs.existsSync(path.join(ROOT, gone))).toBe(false)
    }
  })
})
