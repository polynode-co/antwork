/**
 * The Settings page's sections (antwork.pen "Settings · Account" cEn6N and
 * "Settings · Workspace" j7zyel): one page, `?section=` picks the group shown
 * and the row the sub-nav marks. [YOU] follows the person into every
 * workspace; [WORKSPACE] is what everyone in this one shares. Plan & billing
 * is a link to /billing, not a section.
 */
export const YOU_SECTIONS = ['profile', 'language', 'notifications', 'privacy'] as const
export const WORKSPACE_SECTIONS = ['workspace', 'members', 'approvals'] as const

export type YouSection = (typeof YOU_SECTIONS)[number]
export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number]
export type SettingsSection = YouSection | WorkspaceSection
export type SettingsGroup = 'you' | 'workspace'

const ALL: readonly string[] = [...YOU_SECTIONS, ...WORKSPACE_SECTIONS]

/** A `?section=` value read from the URL, or null when it names nothing. */
export function parseSection(raw: string | null | undefined): SettingsSection | null {
  return raw && ALL.includes(raw) ? (raw as SettingsSection) : null
}

export function groupOf(section: SettingsSection): SettingsGroup {
  return (WORKSPACE_SECTIONS as readonly string[]).includes(section) ? 'workspace' : 'you'
}

/**
 * Where a settings link goes. `invite` focuses the members email field: the
 * switcher's "Invite members" shortcut.
 */
export function settingsHref(workspaceId: string, section: SettingsSection, opts: { invite?: boolean } = {}): string {
  const query = new URLSearchParams({ section })
  if (opts.invite) query.set('invite', '1')
  return `/workspace/${workspaceId}/settings?${query.toString()}`
}
