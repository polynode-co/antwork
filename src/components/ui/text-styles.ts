/**
 * Text styles for what a reader scans for: section titles, the names of
 * fields, metrics and columns, and group headings in a list.
 *
 * They replace 9-11px mono capitals, which were the smallest text on every
 * page and made each section look like the next (analytics first, then the
 * whole workspace, 2026-10-23). Mono stays where it is the brand's voice on
 * something small and fixed: buttons, status chips, timestamps, axis ticks.
 */

/** A section or card title: bold, the first thing read. */
export const SECTION_TITLE = 'font-sans text-[16px] font-semibold leading-tight tracking-[-0.01em] text-ink'

/** The one plain sentence under a section title. */
export const SECTION_NOTE = 'font-sans text-[13px] leading-[1.45] text-ink-soft'

/** The name of a field, a metric or a setting, above or beside its value. */
export const FIELD_LABEL = 'font-sans text-[12.5px] font-semibold leading-tight text-ink-soft'

/** A table's column heading. */
export const COLUMN_HEAD = 'font-sans text-[12px] font-semibold text-ink-soft'

/** A heading that groups the rows or cards under it ("Today", "Next up · 21"). */
export const GROUP_LABEL = 'font-sans text-[13px] font-semibold text-ink'

/** Secondary detail beside a group heading or a row ("3 files · 1 unused"). */
export const META_TEXT = 'font-sans text-[12px] text-ink-muted'
