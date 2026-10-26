import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, type DocsSection, P, Sub, List, Callout } from '@/components/docs/docs-page-layout'

/**
 * How to switch a personal Instagram account to Professional.
 *
 * Instagram refuses a personal account on its own sign-in screen and never
 * sends the user back to us, so the requirement has to be met before the
 * connect, not explained after it. This page is where "Not yet" on the
 * Instagram question leads: the Connections page, first-account setup and the
 * `/connect/instagram` page an AI's link opens. On 2026-10-21 a ChatGPT user
 * opened five Instagram connect links in twelve minutes and left with nothing
 * connected.
 *
 * The menu path matches `connectRequirements.instagram` in
 * `platform-rules.json`, which the MCP tools hand to the assistant.
 */

export const revalidate = 3600

const HREF = '/docs/instagram-professional'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsInstagramProfessional.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: HREF,
    noIndex: isDev,
  })
}

export default async function InstagramProfessionalDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsInstagramProfessional')
  const localePath = locale === 'es' ? '/es' : ''

  const faq = (['cost', 'followers', 'private', 'back'] as const).map((key) => (
    <React.Fragment key={key}>
      <Sub>{t(`faq.${key}Title`)}</Sub>
      <P>{t(`faq.${key}Body`)}</P>
    </React.Fragment>
  ))

  const sections: DocsSection[] = [
    {
      id: 'why',
      title: t('why.title'),
      content: (
        <>
          <P>{t('why.intro')}</P>
          <Callout>{t('why.callout')}</Callout>
        </>
      ),
    },
    {
      id: 'steps',
      title: t('steps.title'),
      content: (
        <>
          <P>{t('steps.intro')}</P>
          <List
            items={(['step1', 'step2', 'step3', 'step4', 'step5', 'step6'] as const).map(
              (step, i) => `${i + 1}. ${t(`steps.${step}`)}`
            )}
          />
        </>
      ),
    },
    {
      id: 'connect',
      title: t('connect.title'),
      content: (
        <>
          <P>{t('connect.body')}</P>
          <P>
            <Link href="/home" className="text-flame underline hover:no-underline">
              {t('connect.cta')}
            </Link>
          </P>
        </>
      ),
    },
    {
      id: 'faq',
      title: t('faq.title'),
      content: <>{faq}</>,
    },
  ]

  return (
    <>
      <StructuredData
        data={breadcrumbStructuredData([
          { name: t('header.breadcrumbRoot'), url: `${siteConfig.url}${localePath}/docs` },
          { name: t('header.breadcrumbCurrent'), url: `${siteConfig.url}${localePath}${HREF}` },
        ])}
      />
      <DocsPageLayout
        href={HREF}
        locale={locale}
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        metaChips={[
          { label: t('header.chips.costLabel'), value: t('header.chips.costValue') },
          { label: t('header.chips.timeLabel'), value: t('header.chips.timeValue') },
        ]}
        tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
        sections={sections}
        showContact
        contactEmail="iker.gonzalez@antwork.io"
        contactFormLabel={t('contact.formCta')}
        contactTitle={t('contact.title')}
        contactSubtitle={t('contact.subtitle')}
        contactLocation={t('contact.location')}
        contactSectionLabel={t('contact.title')}
        crossLinks={[{ href: '/docs/platforms', label: t('crossLinks.platforms') }]}
      />
    </>
  )
}
