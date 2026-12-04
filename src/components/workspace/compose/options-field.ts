/**
 * The per-account settings a publish blocker can point at. Each one marks
 * its control in the options panel with `data-options-field`, so the
 * "Before it goes out" row can open that account's options and focus it.
 */
export type OptionsField =
  | 'tiktok-audience'
  | 'pinterest-board'
  | 'youtube-tags'
  | 'youtube-language'

/** What the options panel scrolls to: an account, and optionally one of its fields. */
export interface OptionsFocus {
  accountId?: string
  field?: OptionsField
  id: number
}

/**
 * Scrolls an account's options block into view and focuses the field, or the
 * block's head when the field is not on screen (a folded section, a panel
 * still loading). Returns whether the field itself was focused.
 */
export function focusOptionsField(block: HTMLElement, field?: OptionsField): boolean {
  const target = field
    ? block.querySelector<HTMLElement>(`[data-options-field="${field}"]`)
    : null
  if (!target) {
    block.scrollIntoView({ block: 'start', behavior: 'smooth' })
    return false
  }
  target.scrollIntoView({ block: 'center', behavior: 'smooth' })
  target.focus({ preventScroll: true })
  return true
}
