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
    title: 'Media API - Antwork Docs',
    description: 'API reference for the Media endpoint. Upload and manage media assets programmatically.',
    path: '/docs/api/media',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
