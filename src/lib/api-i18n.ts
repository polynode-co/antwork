// Utility for API route internationalization
import { NextRequest } from 'next/server'

// Extract locale from request headers
export function getLocaleFromRequest(request: NextRequest): string {
  // Check custom header first (explicit app locale from the frontend)
  const localeHeader = request.headers.get('x-locale')
  if (localeHeader && (localeHeader === 'en' || localeHeader === 'es')) {
    return localeHeader
  }

  // Fallback to Accept-Language header (browser preference)
  const acceptLanguage = request.headers.get('accept-language')
  if (acceptLanguage) {
    // Parse Accept-Language header (e.g., "en-US,en;q=0.9,es;q=0.8")
    // Use the first (highest priority) supported language
    const languages = acceptLanguage.split(',').map(lang => {
      const [code] = lang.trim().split(';')
      return code.toLowerCase().split('-')[0] // Extract base language (en, es)
    })

    const supported = languages.find(lang => lang === 'en' || lang === 'es')
    if (supported) return supported
  }

  // Default to English
  return 'en'
}

// Error message translations
const errorMessages: Record<string, Record<string, string>> = {
  en: {
    'missing_fields': 'Missing required fields',
    'not_found': 'Not found',
    'unauthorized': 'Unauthorized',
    'failed': 'Failed',
    'brand_dna_not_found': 'Brand DNA not found',
    'workspace_not_found': 'Workspace not found',
    'invalid_request': 'Invalid request',
  },
  es: {
    'missing_fields': 'Faltan campos requeridos',
    'not_found': 'No encontrado',
    'unauthorized': 'No autorizado',
    'failed': 'Falló',
    'brand_dna_not_found': 'ADN de marca no encontrado',
    'workspace_not_found': 'Espacio de trabajo no encontrado',
    'invalid_request': 'Solicitud inválida',
  },
}

// Get translated error message
export function getTranslatedError(locale: string, key: string, defaultMessage?: string): string {
  const messages = errorMessages[locale as 'en' | 'es'] || errorMessages.en
  return messages[key] || defaultMessage || key
}






