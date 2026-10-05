import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'

// Rendered per request, as every route was before the root layout stopped
// reading headers (#796). The page reads the OAuth request off the query string
// with a top-level `useSearchParams()`, which cannot be prerendered without a
// Suspense boundary, and a consent screen has nothing worth caching anyway.
export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)

  return generatePageMetadata({
    locale,
    title: 'Authorize Application - Antwork',
    description: 'Authorize a third-party application to access your Antwork workspace.',
    path: '/oauth/consent',
    noIndex: true,
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
