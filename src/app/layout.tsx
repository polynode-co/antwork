import { Inter } from 'next/font/google'
import '@/styles/globals.css'
import type { Metadata } from 'next'
import { HtmlLang } from '@/components/locale/html-lang'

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

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={inter.className}>
        <HtmlLang />
        {children}
      </body>
    </html>
  )
} 