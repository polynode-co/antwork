import type React from 'react'

// Apart from landing-footer-view.tsx, a client module: a server page importing a
// value from there gets a client reference, not the string.

/**
 * One button of the footer's closing ask, seated in a grid cell: the cell is
 * its box, `span` table columns wide. `content` fills the cell and centres
 * itself; the cell draws the border and the hover.
 */
export type FooterCell = { key: string; content: React.ReactNode; span?: number }

/** What a cell's own link or button takes to fill the cell and centre its label. */
export const FOOTER_CELL_CONTENT =
  'flex h-full w-full items-center justify-center gap-2 px-4 text-[14px] font-semibold text-white'
