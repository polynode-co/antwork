import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { TroubleshootingPage, troubleshootingMetadata } from '@/components/docs/troubleshooting-page'

export const revalidate = 3600

const HREF = '/docs/troubleshooting/media'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return troubleshootingMetadata(locale, 'media', HREF)
}

export default async function MediaDocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <TroubleshootingPage locale={locale} page="media" href={HREF} />
}
