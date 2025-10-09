import React from 'react'
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import '@/styles/globals.css'
import { AuthProvider } from '@/components/auth/auth-context'
import { ProjectProvider } from '@/contexts/project-context'
// Error boundary removed - customize as needed
import { Toaster } from '@/components/ui/sonner'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} - Build Your SaaS Platform`,
  description: 'Your SaaS description',
  keywords: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}, SaaS, platform, AI, authentication, dashboard, modern UI`,
  authors: [{ name: `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Team` }],
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon.ico',
    apple: '/logo.png',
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
        <AuthProvider>
          <ProjectProvider>
            {children}
            <Toaster position="bottom-right" richColors />
          </ProjectProvider>
        </AuthProvider>
      </body>
    </html>
  )
} 