// Note: notFound and getRequestConfig are imported where needed
// This file only contains configuration constants and utilities

// Supported locales
export const locales = ['en', 'es'] as const
export type Locale = (typeof locales)[number]

// Default locale
export const defaultLocale: Locale = 'en'

// Locale configuration
export const localeConfig = {
  en: {
    label: 'English',
    flag: '🇺🇸',
  },
  es: {
    label: 'Español',
    flag: '🇪🇸',
  },
} as const

// Validate locale
export function isValidLocale(locale: string): locale is Locale {
  return locales.includes(locale as Locale)
}

// Get locale from string or return default
export function getLocale(locale: string | undefined): Locale {
  if (locale && isValidLocale(locale)) {
    return locale
  }
  return defaultLocale
}

// Note: The actual getRequestConfig is exported from request.ts
// This file only contains configuration constants and utilities






