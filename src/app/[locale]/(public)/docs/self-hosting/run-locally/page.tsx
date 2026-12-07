import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { SelfHostingPage, selfHostingMetadata } from '@/components/docs/self-hosting-page'

/** Run it locally: the requirements, the commands, signing in and demo data. The copy is in `docsSelfHosting.topics.local`. */

export const revalidate = 3600

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return selfHostingMetadata(locale, 'local')
}

export default async function SelfHostingRunLocallyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <SelfHostingPage locale={locale} topic="local" />
}
