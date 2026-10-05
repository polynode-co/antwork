import { NextIntlClientProvider } from 'next-intl'
import { setRequestLocale } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { isValidLocale, locales } from '@/i18n/config'
import { HtmlDocument } from '@/components/layout/html-document'
import { AuthProvider } from '@/components/auth/auth-context'
import { SubscriptionProvider } from '@/contexts/subscription-context'
import { ErrorBoundary } from '@/components/common/error-boundary'
import { ErrorSuppression } from '@/components/common/error-suppression'
import { Toaster } from '@/components/ui/sonner'
import { GoogleAnalytics } from '@/components/analytics/google-analytics'
import { PostHog, PostHogPageView } from '@/components/analytics/posthog-provider'
import { LocaleRedirect } from '@/components/locale/locale-redirect'
import { Suspense } from 'react'
import enMessages from '@/messages/en.json'
import esMessages from '@/messages/es.json'

// Both locales are known at build time. Without this the `[locale]` segment has
// no params to prerender, so every page under it renders on demand per request.
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }))
}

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
    <HtmlDocument locale={locale}>
      <NextIntlClientProvider messages={messages} locale={locale}>
        <ErrorSuppression />
        <ErrorBoundary>
          <GoogleAnalytics />
          <PostHog />
          <AuthProvider>
            <SubscriptionProvider>
              <Suspense fallback={null}>
                <PostHogPageView />
              </Suspense>
              <LocaleRedirect />
              {children}
              <Toaster
                position="bottom-right"
                closeButton
              />
            </SubscriptionProvider>
          </AuthProvider>
        </ErrorBoundary>
      </NextIntlClientProvider>
    </HtmlDocument>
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






