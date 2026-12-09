import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { TroubleshootingPage, troubleshootingMetadata } from '@/components/docs/troubleshooting-page'

export const revalidate = 3600

const HREF = '/docs/troubleshooting/facebook-connect'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return troubleshootingMetadata(locale, 'facebookConnect', HREF)
}

export default async function FacebookConnectDocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <TroubleshootingPage locale={locale} page="facebookConnect" href={HREF} />
}
