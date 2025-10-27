import { Metadata } from 'next'
import { generatePageMetadata } from '@/lib/seo'

export const metadata: Metadata = generatePageMetadata({
  title: 'Terms of Service - Antwork',
  description: 'Read our terms of service and user agreement for using Antwork AI social media automation platform.',
  path: '/terms',
  keywords: ['terms of service', 'user agreement', 'terms and conditions', 'Antwork terms']
})

export default function TermsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>
}

