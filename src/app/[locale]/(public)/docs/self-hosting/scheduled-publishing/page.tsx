import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { SelfHostingPage, selfHostingMetadata } from '@/components/docs/self-hosting-page'

/** Scheduled publishing without Cloud Tasks: a scheduler that calls the app every minute. The copy is in `docsSelfHosting.topics.scheduling`. */

export const revalidate = 3600

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return selfHostingMetadata(locale, 'scheduling')
}

export default async function SelfHostingScheduledPublishingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <SelfHostingPage locale={locale} topic="scheduling" />
}
