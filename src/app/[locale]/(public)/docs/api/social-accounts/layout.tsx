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
    title: 'Social Accounts API - Antwork Docs',
    description: 'API reference for the Social Accounts endpoint. Manage connected social media accounts programmatically.',
    path: '/docs/api/social-accounts',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
