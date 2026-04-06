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
    title: 'Authentication - Antwork Docs',
    description: 'Learn how to authenticate with Antwork using OAuth 2.0 for MCP-based social media management.',
    path: '/docs/authentication',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
