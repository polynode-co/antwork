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
    title: 'Posts API - Antwork Docs',
    description: 'API reference for the Posts endpoint. Create, schedule, and publish social media posts programmatically.',
    path: '/docs/api/posts',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
