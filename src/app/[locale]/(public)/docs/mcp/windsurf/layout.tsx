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
    title: 'Windsurf Setup - Antwork Docs',
    description: 'Learn how to connect Antwork to Windsurf for AI-powered social media management from your IDE.',
    path: '/docs/mcp/windsurf',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
