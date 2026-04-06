import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { DocsLayout } from '@/components/docs/docs-layout'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)

  return generatePageMetadata({
    locale,
    title: 'Quick Start Guide - Antwork Docs',
    description: 'Get started with Antwork\'s MCP server for AI-powered social media management. Connect your IDE and start creating on-brand content in minutes.',
    path: '/docs',
  })
}

export default function DocsRootLayout({ children }: { children: React.ReactNode }) {
  return <DocsLayout>{children}</DocsLayout>
}
