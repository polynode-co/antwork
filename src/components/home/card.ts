/**
 * The one card style on Home: the raised ink card used across the workspace
 * (Connections' step cards, RaisedButton's lift), with a band header. Every
 * box on the page uses it, so nothing reads as more or less important by
 * accident of styling.
 */
export const homeCard =
  'bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden'

export const homeCardHead =
  'flex items-center justify-between gap-3 min-h-[42px] px-[18px] py-2 bg-band border-b-[1.5px] border-ink'

// Bold sans, not 10px mono capitals: a card is named before it is read (2026-10-23).
export const homeCardTitle = 'font-sans text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink'
