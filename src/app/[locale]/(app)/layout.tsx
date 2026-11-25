// The signed-in app loads the full stylesheet the way every page used to: a
// <link> in the <head>. Public pages inline theirs instead (#3355,
// components/layout/critical-styles.tsx).
import '@/styles/globals.css'
import type { Metadata } from 'next'
import { AppLayoutClient } from '@/components/layout/app-layout-client'
import { IntlScope } from '@/i18n/intl-scope'

// Signed-in pages are never search results. Without this they inherited the
// root `index, follow`, and Google indexed /home from links alone.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

// A server component so it can add the app's message scope around everything
// signed-in. The client shell (auth guard, workspace + jobs providers) is
// `AppLayoutClient`.
export default async function AppLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  return (
    <IntlScope scope="app" locale={locale}>
      <AppLayoutClient>{children}</AppLayoutClient>
    </IntlScope>
  )
}
