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
import { PostHog, PostHogPageView } from '@/components/analytics/posthog-provider'
import { CookieBanner } from '@/components/analytics/cookie-banner'
import { LocaleRedirect } from '@/components/locale/locale-redirect'
import { Suspense } from 'react'
import { scopeMessages } from '@/i18n/intl-scope'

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

  // Only the `root` namespaces. Every segment adds its own with `IntlScope`;
  // see src/i18n/client-namespaces.ts. This used to be the whole catalog,
  // ~440 KB of JSON in every page's payload.
  const messages = scopeMessages(locale, 'root')

  return (
    <HtmlDocument locale={locale}>
      <NextIntlClientProvider messages={messages} locale={locale}>
        <ErrorSuppression />
        <ErrorBoundary>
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
              <CookieBanner />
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






