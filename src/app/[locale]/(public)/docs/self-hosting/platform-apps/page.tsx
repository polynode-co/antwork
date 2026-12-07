import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { SelfHostingPage, selfHostingMetadata } from '@/components/docs/self-hosting-page'

/** Bring your platform apps: a developer app on every network you post to. The copy is in `docsSelfHosting.topics.apps`. */

export const revalidate = 3600

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return selfHostingMetadata(locale, 'apps')
}

export default async function SelfHostingPlatformAppsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <SelfHostingPage locale={locale} topic="apps" />
}
