import React from 'react'
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import '@/styles/globals.css'
import { AuthProvider } from '@/components/auth/auth-context'
import { OnboardingGuard } from '@/components/auth/onboarding-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { TourProvider } from '@/contexts/tour-context'
// Error boundary removed - customize as needed
import { Toaster } from '@/components/ui/sonner'
import { GoogleAnalytics } from '@/components/analytics/google-analytics'

const inter = Inter({ subsets: ['latin'] })

const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NODE_ENV === 'development';

export const metadata: Metadata = {
  title: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} - Build Your SaaS Platform`,
  description: 'Your SaaS description',
  keywords: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}, SaaS, platform, AI, authentication, dashboard, modern UI`,
  authors: [{ name: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Workspace` }],
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon.ico',
    apple: '/logo.png',
  },
  // Prevent indexing in dev environment
  ...(isDev && {
    robots: {
      index: false,
      follow: false,
      nocache: true,
      googleBot: {
        index: false,
        follow: false,
        noimageindex: true,
        'max-video-preview': -1,
        'max-image-preview': 'none',
        'max-snippet': -1,
      },
    },
  }),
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
        <GoogleAnalytics />
        <AuthProvider>
          <OnboardingGuard>
            <WorkspaceProvider>
              <TourProvider>
                {children}
                <Toaster position="bottom-right" richColors />
              </TourProvider>
            </WorkspaceProvider>
          </OnboardingGuard>
        </AuthProvider>
      </body>
    </html>
  )
} 