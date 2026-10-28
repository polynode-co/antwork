/**
 * Centralized Color Configuration
 *
 * Source of truth for the brand palette in TypeScript. The same values are
 * defined as CSS variables in globals.css and as Tailwind colors.
 *
 * @see src/styles/globals.css for CSS variable definitions
 * @see tailwind.config.js for Tailwind color configuration
 *
 * The mode-specific variants (paletteColorsLight/Dark), the social-media colour
 * map, and the getPaletteColor/usePaletteColor accessor helpers that used to
 * live here were removed — nothing imported them, and the light/dark variants
 * were identity copies of the base palette. Theme handling goes through CSS
 * variables, not TS.
 */

// Base palette colors (hex format) - Brand identity colors
export const paletteColors = {
  cream: '#FAF3E1',
  warmBeige: '#F5E7C6',
  orange: '#FF6D1F',
  dark: '#222222',
  darkLighter: '#2a2a2a',
} as const;

// Legacy aliases. Consumed by tailwind.config.js to emit the `palette-gold`,
// `palette-navy` and `palette-blue` utility classes, which are still used
// across the app. Not imported directly from TypeScript.
export const paletteAliases = {
  gold: paletteColors.orange,
  navy: paletteColors.dark,
  blue: paletteColors.orange,
} as const;

/**
 * The surface palette — the "automate" design language shared by the marketing
 * site and the workspace.
 *
 * These are the hexes the marketing pages already write inline (`bg-[#FDFCF9]`,
 * `border-[#E5E2DC]`, …). Naming them changes nothing on screen; it just makes
 * the language addressable, so a page can say `bg-paper` instead of restating
 * the hex and drifting from it later.
 *
 * Deliberately NOT folded into `palette` above: that set is the older brand
 * palette (cream #FAF3E1, dark #222222) and its values differ. Two names for
 * two systems is honest; one name for both would silently repaint things.
 *
 * Names avoid Tailwind's shadcn slots (`accent`, `muted`, `card`, `border`,
 * `background`, `destructive`, …) which are already bound to `hsl(var(--…))`.
 */
export const surfaceColors = {
  /** Page ground. */
  paper: '#FDFCF9',
  /** The ground *behind* the app: rail and top bar, one step down from paper. */
  shell: '#F0ECE3',
  /** Tinted band: table headers, inset readouts, alternating sections. */
  band: '#FAF7F1',
  /** Hairline rule. */
  rule: '#E5E2DC',
  /** Softer rule, used where a divider should recede. */
  ruleSoft: '#EAE7E0',
  /** Heavier rule, for edges that must read as an input: field borders, the
   *  footer that closes a panel. A hairline disappears against `band`. */
  ruleStrong: '#D8D3C9',
  /** Primary text and borders. */
  ink: '#1A1A1A',
  /** Body copy. */
  inkSoft: '#555555',
  /** Meta / secondary labels. */
  inkMuted: '#777777',
  /** Quietest text. */
  inkFaint: '#999999',
  /** Warm counterpart to `inkMuted`, for mono meta labels set on `band` —
   *  field captions, transport lines, icon affordances. Neutral grey goes
   *  slightly cold against the tinted ground; this sits in the same family. */
  inkWarm: '#8C857D',
  /** The one accent. */
  flame: '#FF6D1F',
  /** Accent tint, used behind icon tiles. */
  flameTint: '#FFF1E8',
  /** The hard offset shadow colour. */
  lift: '#525252',
  danger: '#B91C1C',
  ok: '#16A34A',
  /** Scheduled posts: on their way, not yet out. */
  info: '#2563EB',
} as const;
