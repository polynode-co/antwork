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
    title: 'OpenClaw Setup - Antwork Docs',
    description: 'Learn how to connect Antwork to OpenClaw for AI-powered social media management.',
    path: '/docs/mcp/openclaw',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
