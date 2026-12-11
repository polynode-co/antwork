/**
 * The Settings page's sections (antwork.pen "Settings · Account" cEn6N,
 * "Settings · Workspace" j7zyel and "Plan & billing" dGxDU): one page,
 * `?section=` picks the group shown and the row the sub-nav marks. [YOU]
 * follows the person into every workspace; [WORKSPACE] is what everyone in
 * this one shares; [PLAN] is the person's plan, the same in every workspace.
 */
/**
 * `apps` is Connected apps: the AI assistants signed in to the account, revocable there.
 * `security` is Sign out everywhere: every browser session and AI connection at once.
 */
export const YOU_SECTIONS = ['profile', 'language', 'notifications', 'privacy', 'apps', 'security'] as const
export const WORKSPACE_SECTIONS = ['workspace', 'members', 'approvals'] as const
/** `invoices` (#3321) is for anyone with a Stripe customer, on a plan or not. */
export const PLAN_SECTIONS = ['billing', 'invoices'] as const

export type YouSection = (typeof YOU_SECTIONS)[number]
export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number]
export type PlanSection = (typeof PLAN_SECTIONS)[number]
export type SettingsSection = YouSection | WorkspaceSection | PlanSection
export type SettingsGroup = 'you' | 'workspace' | 'plan'

const ALL: readonly string[] = [...YOU_SECTIONS, ...WORKSPACE_SECTIONS, ...PLAN_SECTIONS]

/** A `?section=` value read from the URL, or null when it names nothing. */
export function parseSection(raw: string | null | undefined): SettingsSection | null {
  return raw && ALL.includes(raw) ? (raw as SettingsSection) : null
}

export function groupOf(section: SettingsSection): SettingsGroup {
  if ((PLAN_SECTIONS as readonly string[]).includes(section)) return 'plan'
  return (WORKSPACE_SECTIONS as readonly string[]).includes(section) ? 'workspace' : 'you'
}

/**
 * Where a settings link goes. `invite` focuses the members email field: the
 * switcher's "Invite members" shortcut. Plan links with a plan or a reason
 * are `billingHref` (`lib/billing/billing-link.ts`).
 */
export function settingsHref(workspaceId: string, section: SettingsSection, opts: { invite?: boolean } = {}): string {
  const query = new URLSearchParams({ section })
  if (opts.invite) query.set('invite', '1')
  return `/workspace/${workspaceId}/settings?${query.toString()}`
}

/**
 * Where `/billing` sends a plans user: their workspace's Plan & billing
 * section, with every parameter the link carried (`plan`, `reason`,
 * `interval`, `success`, `ref`, utm tags) and its fragment
 * (`#x-link-credits`). `section` is always `billing`, whatever came in.
 */
export function billingSectionRedirect(workspaceId: string, search: string, hash = ''): string {
  const incoming = new URLSearchParams(search)
  const query = new URLSearchParams({ section: 'billing' })
  incoming.forEach((value, key) => {
    if (key !== 'section') query.append(key, value)
  })
  return `/workspace/${encodeURIComponent(workspaceId)}/settings?${query.toString()}${hash}`
}
