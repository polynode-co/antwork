import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  
  // Set the locale for this request
  setRequestLocale(locale)
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'
  
  return generatePageMetadata({
    locale,
    title: 'Pricing - Antwork | AI Social Media Automation Plans',
    description: 'Choose the perfect plan for your social media automation needs. Start free with 3 social accounts, AI content generation, and automated scheduling. Upgrade to Pro for unlimited accounts and advanced features.',
    path: '/pricing',
    keywords: [
      'Antwork pricing',
      'social media automation pricing',
      'AI content generation pricing',
      'social media management plans',
      'free social media tool',
      'affordable social media automation',
      'social media scheduling pricing'
    ],
    noIndex: isDev,
  })
}

export default function PricingLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>
}






