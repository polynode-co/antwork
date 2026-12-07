import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { SelfHostingPage, selfHostingMetadata } from '@/components/docs/self-hosting-page'

/** Your own Firebase project, configured in `.env`. The copy is in `docsSelfHosting.topics.firebase`. */

export const revalidate = 3600

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return selfHostingMetadata(locale, 'firebase')
}

export default async function SelfHostingFirebasePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <SelfHostingPage locale={locale} topic="firebase" />
}
