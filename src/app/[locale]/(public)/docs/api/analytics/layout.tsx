import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)

  return generatePageMetadata({
    locale,
    title: 'Analytics API - Antwork Docs',
    description: 'API reference for the Analytics endpoint. Access social media performance data programmatically.',
    path: '/docs/api/analytics',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
