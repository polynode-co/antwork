import { Inter } from 'next/font/google'
import '@/styles/globals.css'
import type { Metadata } from 'next'
import { headers } from 'next/headers'

const inter = Inter({ subsets: ['latin'] })

const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

export const metadata: Metadata = {
  // Base metadata - locale-specific metadata is handled in [locale]/layout.tsx
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon.ico',
    apple: '/logo.svg',
  },
  robots: {
    index: !isDev,
    follow: !isDev,
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Extract locale from middleware-set header
  const headersList = await headers()
  const locale = headersList.get('x-locale') || 'en'
  
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className={inter.className}>
        {children}
      </body>
    </html>
  )
} 