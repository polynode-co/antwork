import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { TroubleshootingPage, troubleshootingMetadata } from '@/components/docs/troubleshooting-page'

export const revalidate = 3600

const HREF = '/docs/troubleshooting/sign-in'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  return troubleshootingMetadata(locale, 'signIn', HREF)
}

export default async function SignInDocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  return <TroubleshootingPage locale={locale} page="signIn" href={HREF} />
}
