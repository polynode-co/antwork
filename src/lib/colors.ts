/**
 * Centralized Color Configuration
 * 
 * This is the single source of truth for all colors used in the application.
 * Colors are defined here and referenced throughout the app via:
 * - CSS variables in globals.css
 * - Tailwind config for utility classes
 * - Direct imports in TypeScript/React components
 * 
 * @see src/styles/globals.css for CSS variable definitions
 * @see tailwind.config.js for Tailwind color configuration
 * 
 * Color System Philosophy:
 * - Base palette: Brand identity colors that remain consistent
 * - Mode-specific: Optimized variations for light/dark mode when needed
 * - Semantic tokens: Map palette colors to UI roles (background, foreground, etc.)
 */

// Base palette colors (hex format) - Brand identity colors
// These are your core brand colors that define your visual identity
export const paletteColors = {
  cream: '#FAF3E1',
  warmBeige: '#F5E7C6',
  orange: '#FF6D1F',
  dark: '#222222',
  darkLighter: '#2a2a2a',
} as const;

// Mode-specific color variations
// Use these when a color needs slight adjustments for optimal contrast/readability in each mode
export const paletteColorsLight = {
  // Light mode optimized versions (if needed)
  // Most colors can use base palette, but some may need slight adjustments
  cream: paletteColors.cream, // Works well as-is
  warmBeige: paletteColors.warmBeige, // Works well as-is
  orange: paletteColors.orange, // Works well as-is
  dark: paletteColors.dark, // Works well as-is
  darkLighter: paletteColors.darkLighter, // Works well as-is
} as const;

export const paletteColorsDark = {
  // Dark mode optimized versions (if needed)
  // Some colors might need to be slightly lighter/darker for better contrast
  cream: paletteColors.cream, // Works well as-is for text on dark
  warmBeige: paletteColors.warmBeige, // Works well as-is
  orange: paletteColors.orange, // Works well as-is
  dark: paletteColors.dark, // Works well as-is for backgrounds
  darkLighter: paletteColors.darkLighter, // Works well as-is
} as const;

// Legacy aliases for backward compatibility
export const paletteAliases = {
  gold: paletteColors.orange,
  navy: paletteColors.dark,
  blue: paletteColors.orange,
} as const;

// Social media platform colors
export const socialMediaColors = {
  linkedin: '#0A66C2',
  facebook: '#1877F2',
  youtube: '#FF0000',
  instagram: {
    start: '#E4405F',
    end: '#FCAF45',
  },
  x: '#000000',
  threads: '#000000',
  tiktok: '#000000',
  pinterest: '#FFFFFF',
} as const;

// Utility functions
export function getPaletteColor(key: keyof typeof paletteColors): string {
  return paletteColors[key];
}

/**
 * Get palette color optimized for the current mode
 * @param key - Color key from palette
 * @param mode - 'light' | 'dark' | 'auto' (default: 'auto' - detects from DOM)
 */
export function getPaletteColorForMode(
  key: keyof typeof paletteColors,
  mode: 'light' | 'dark' | 'auto' = 'auto'
): string {
  if (mode === 'auto') {
    if (typeof window !== 'undefined') {
      mode = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    } else {
      mode = 'light'; // Default for SSR
    }
  }
  
  const palette = mode === 'dark' ? paletteColorsDark : paletteColorsLight;
  return palette[key];
}

export function getSocialMediaColor(platform: string): string | { start: string; end: string } {
  return socialMediaColors[platform as keyof typeof socialMediaColors] || '#000000';
}

// For use in React components when you need colors programmatically
export function usePaletteColor(key: keyof typeof paletteColors): string {
  return paletteColors[key];
}

/**
 * React hook to get mode-aware palette color
 * Use this in React components that need to respond to theme changes
 */
export function usePaletteColorForMode(
  key: keyof typeof paletteColors,
  mode?: 'light' | 'dark'
): string {
  // In a real implementation, you'd use a theme context hook here
  // For now, this is a simple implementation
  if (mode) {
    return getPaletteColorForMode(key, mode);
  }
  return getPaletteColorForMode(key, 'auto');
}

// For CSS variable access in inline styles
export function getCSSVariable(colorVar: string): string {
  if (typeof window !== 'undefined') {
    return getComputedStyle(document.documentElement)
      .getPropertyValue(colorVar);
  }
  return '';
}

// Type exports for better TypeScript support
export type PaletteColorKey = keyof typeof paletteColors;
export type SocialMediaPlatform = keyof typeof socialMediaColors;
