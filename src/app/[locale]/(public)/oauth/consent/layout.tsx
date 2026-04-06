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
    title: 'Authorize Application - Antwork',
    description: 'Authorize a third-party application to access your Antwork workspace.',
    path: '/oauth/consent',
    noIndex: true,
  })
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
