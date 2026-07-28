import { NextIntlClientProvider } from 'next-intl'
import { setRequestLocale } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { isValidLocale } from '@/i18n/config'
import { AuthProvider } from '@/components/auth/auth-context'
import { SubscriptionProvider } from '@/contexts/subscription-context'
import { ThemeProvider } from '@/contexts/theme-context'
import { ErrorBoundary } from '@/components/common/error-boundary'
import { ErrorSuppression } from '@/components/common/error-suppression'
import { Toaster } from '@/components/ui/sonner'
import { GoogleAnalytics } from '@/components/analytics/google-analytics'
import { PostHog, PostHogPageView } from '@/components/analytics/posthog-provider'
import { AttributionCapture } from '@/components/analytics/attribution-capture'
import { LocaleRedirect } from '@/components/locale/locale-redirect'
import { Suspense } from 'react'
import enMessages from '@/messages/en.json'
import esMessages from '@/messages/es.json'

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  // Validate locale
  if (!isValidLocale(locale)) {
    notFound()
  }

  // Enable static rendering and set the locale for this request
  // This is required for getMessages() to work correctly
  setRequestLocale(locale)

  // Load messages for the specific locale
  const messages = locale === 'es' ? esMessages : enMessages

  return (
    <NextIntlClientProvider messages={messages} locale={locale}>
      <ErrorSuppression />
      <ErrorBoundary>
        <GoogleAnalytics />
        <PostHog />
        <AuthProvider>
          <SubscriptionProvider>
            <ThemeProvider>
              <Suspense fallback={null}>
                <PostHogPageView />
                <AttributionCapture />
              </Suspense>
              <LocaleRedirect />
              {children}
              <Toaster
                position="bottom-right"
                closeButton
              />
            </ThemeProvider>
          </SubscriptionProvider>
        </AuthProvider>
      </ErrorBoundary>
    </NextIntlClientProvider>
  )
}

// Generate metadata for SEO
// Note: Hreflang alternates are now handled by individual page generateMetadata functions
// This prevents incorrect hreflang tags for pages that don't exist in all locales
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const isValid = isValidLocale(locale)
  
  if (!isValid) {
    return {}
  }

  // Return empty metadata - let individual pages handle their own alternates
  return {}
}






