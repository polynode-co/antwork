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
