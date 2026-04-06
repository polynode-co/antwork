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
    title: 'Scheduling API - Antwork Docs',
    description: 'API reference for the Scheduling endpoint. Manage optimal posting times programmatically.',
    path: '/docs/api/scheduling',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
