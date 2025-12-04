import { Metadata } from 'next'
import { generatePageMetadata } from '@/lib/seo'

export const metadata: Metadata = generatePageMetadata({
  title: 'Privacy Policy - Antwork',
  description: 'Learn how Antwork protects your data and privacy. We never share your information with third parties. Your data is encrypted and secure.',
  path: '/privacy',
  keywords: ['privacy policy', 'data protection', 'user privacy', 'secure social media automation']
})

export default function PrivacyLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>
}

