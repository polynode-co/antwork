import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { permanentRedirect } from '@/i18n/routing'
import { breadcrumbStructuredData, faqStructuredData, generatePageMetadata, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { AllAtOncePage, allAtOnceFaq } from '@/components/socials/all-at-once-page'
import { ALL_AT_ONCE, ALL_AT_ONCE_PATH, allAtOnceVars } from '@/components/socials/all-at-once-content'
import { HUB } from '@/components/socials/socials-hub-content'

export const revalidate = 3600

/**
 * "Post on all social media at once" (#359), under /socials because it is the
 * socials hub's own claim (one message, every account) made into a how-to,
 * beside the network pages it links to. English only (`ENGLISH_ONLY_PAGES`):
 * `/es/socials/all-at-once` goes to the Spanish hub.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale: 'en',
    title: ALL_AT_ONCE.meta.title,
    description: ALL_AT_ONCE.meta.description(allAtOnceVars()),
    type: 'docs',
    path: ALL_AT_ONCE_PATH,
    noIndex: isDev || locale !== 'en',
    englishOnly: true,
  })
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  if (locale !== 'en') permanentRedirect({ href: '/socials', locale })

  return (
    <>
      <AllAtOncePage />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: 'Home', url: siteConfig.url },
            { name: HUB.crumb.en, url: `${siteConfig.url}/socials` },
            { name: ALL_AT_ONCE.crumb, url: `${siteConfig.url}${ALL_AT_ONCE_PATH}` },
          ]),
          faqStructuredData(allAtOnceFaq().data),
        ]}
      />
    </>
  )
}
