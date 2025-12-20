import { getRequestConfig } from 'next-intl/server'
import { isValidLocale } from './config'

export default getRequestConfig(async ({ requestLocale }) => {
  // This typically corresponds to the `[locale]` segment
  let locale = await requestLocale

  // Ensure that a valid locale is used
  if (!locale || !isValidLocale(locale)) {
    locale = 'en' // Default to English
  }

  return {
    locale,
    messages: (await import(`@/messages/${locale}.json`)).default,
  }
})






