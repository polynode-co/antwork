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
    title: 'Workspace API - Antwork Docs',
    description: 'API reference for the Workspace endpoint. Manage workspaces and settings programmatically.',
    path: '/docs/api/workspace',
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
