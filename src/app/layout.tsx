import React, { Suspense } from 'react'
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import '@/styles/globals.css'
import { AuthProvider } from '@/components/auth/auth-context'
import { OnboardingGuard } from '@/components/auth/onboarding-guard'
import { PaymentGuard } from '@/components/auth/payment-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { TourProvider } from '@/contexts/tour-context'
import { ErrorBoundary } from '@/components/common/error-boundary'
import { ErrorSuppression } from '@/components/common/error-suppression'
import { Toaster } from '@/components/ui/sonner'
import { GoogleAnalytics } from '@/components/analytics/google-analytics'
import { PostHog, PostHogPageView } from '@/components/analytics/posthog-provider'
import { generatePageMetadata } from '@/lib/seo'

const inter = Inter({ subsets: ['latin'] })

const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

export const metadata: Metadata = {
  ...generatePageMetadata({
    noIndex: isDev // Only index in production
  }),
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon.ico',
    apple: '/logo.svg',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <ErrorSuppression />
        <ErrorBoundary>
          <GoogleAnalytics />
          <PostHog />
          <AuthProvider>
            <Suspense fallback={null}>
              <PostHogPageView />
            </Suspense>
            <OnboardingGuard>
              <PaymentGuard>
                <WorkspaceProvider>
                  <TourProvider>
                    {children}
                    <Toaster position="bottom-right" richColors />
                  </TourProvider>
                </WorkspaceProvider>
              </PaymentGuard>
            </OnboardingGuard>
          </AuthProvider>
        </ErrorBoundary>
      </body>
    </html>
  )
} 