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
    title: 'Claude Code Setup - Antwork Docs',
    description: 'Learn how to connect Antwork to Claude Code for AI-powered social media management from your terminal.',
    path: '/docs/mcp/claude-code',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
