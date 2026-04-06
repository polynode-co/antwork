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
    title: 'Brand DNA API - Antwork Docs',
    description: 'API reference for the Brand DNA endpoint. Manage brand voice and identity programmatically.',
    path: '/docs/api/brand-dna',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
