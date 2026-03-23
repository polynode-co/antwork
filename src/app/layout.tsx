import { Inter } from 'next/font/google'
import '@/styles/globals.css'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { jetbrainsMono, ibmPlexMono } from '@/lib/fonts'

const inter = Inter({
  subsets: ['latin'],
  display: 'swap', // Ensure text remains visible during font load
  preload: true,
  variable: '--font-inter',
})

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
  // Preconnect to critical third-party domains for faster resource loading
  other: {
    'dns-prefetch': 'https://fonts.googleapis.com',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Extract locale from middleware-set header
  // With ISR (not force-static), middleware runs on first request,
  // ensuring headers are available and locale is correctly set
  const headersList = await headers()
  const locale = headersList.get('x-locale') || 'en'
  
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Prevent flash of light theme on page load for dark mode users */}
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem('theme');if(t==='dark')document.documentElement.classList.add('dark')}catch(e){}})()` }} />
        {/* Preconnect to critical third-party domains */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        <link rel="dns-prefetch" href="https://www.google-analytics.com" />
        <link rel="dns-prefetch" href="https://firebasestorage.googleapis.com" />
      </head>
      <body className={`${inter.className} ${jetbrainsMono.variable} ${ibmPlexMono.variable}`}>
        {children}
      </body>
    </html>
  )
} 