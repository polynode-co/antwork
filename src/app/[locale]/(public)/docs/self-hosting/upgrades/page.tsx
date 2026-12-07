import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { SelfHostingPage, selfHostingMetadata } from '@/components/docs/self-hosting-page'

/** Moving a self-hosted copy to a newer release. The copy is in `docsSelfHosting.topics.upgrades`. */

export const revalidate = 3600

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return selfHostingMetadata(locale, 'upgrades')
}

export default async function SelfHostingUpgradesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <SelfHostingPage locale={locale} topic="upgrades" />
}
