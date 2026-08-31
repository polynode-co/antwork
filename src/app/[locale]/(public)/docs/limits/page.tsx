import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsSectionNav } from '@/lib/docs-surfaces'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  Callout,
  Code,
  ToolTable,
} from '@/components/docs/docs-page-layout'
import { FREE_ACCOUNT_ALLOWANCE, SELF_SERVE_ACCOUNT_CEILING, PLAN_LIMITS } from '@/lib/plan-limits'
import {
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_VIDEO_PDF_UPLOAD_BYTES,
} from '@/lib/media/upload-limits'
import { formatFileSize } from '@/lib/platforms/common/media-specs'

/**
 * Limits, allowances and the post lifecycle.
 *
 * Same rule as `/docs/platforms`: every number is imported from the constant
 * the server enforces, never typed. `FREE_ACCOUNT_ALLOWANCE` is the one that
 * matters most — it is simultaneously the free tier, the price boundary and
 * the number `checkSocialAccountLimit` compares against, so a page quoting a
 * different figure would be describing a product we do not sell.
 *
 * Deliberately explains what a FAILED post means. A real user scheduled a
 * 4:23 video to YouTube Shorts on 2026-08-30, it failed at midnight against a
 * 3:00 cap, and the only place that said so was the post itself. The limit was
 * published; the consequence of crossing it was not.
 *
 * There is no §Posts section while `postsMetered` is false, which is every plan
 * today. It used to be a section whose entire content was that posts had been
 * metered until 2026-08-31 and were not any more — a heading over an absence,
 * and the page's largest block. The one durable sentence in it moved into
 * §Connected accounts. The section still builds itself the moment any plan sets
 * `postsPerCycle`, so the page cannot go on claiming there is no cap once
 * there is one; that conditional, not the prose, is what keeps it honest.
 */

export const revalidate = 3600

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsLimits.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: '/docs/limits',
    noIndex: isDev,
  })
}

/** Mirrors the helper in the sibling docs pages rather than sharing it. */
function renderInlineCode(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
          <Code key={i}>{part.slice(1, -1)}</Code>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  )
}

export default async function LimitsDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsLimits')

  // '' for English, '/es' for Spanish — the JSON-LD named the English URLs on
  // both locales before this.
  const localePath = locale === 'es' ? '/es' : ''
  const allowance = String(FREE_ACCOUNT_ALLOWANCE)
  const ceiling = SELF_SERVE_ACCOUNT_CEILING.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US')
  // Every plan is null today. Rendered as a fact rather than a number, and
  // asserted in `docs-limits-quota.test.ts` — if a cap ever comes back, the
  // page must not keep claiming there is none.
  const postsMetered = Object.values(PLAN_LIMITS).some((p) => p.postsPerCycle !== null)

  const statusRows = (['draft', 'scheduled', 'published', 'failed'] as const).map((status) => ({
    name: status,
    desc: t(`lifecycle.status.${status}`),
  }))

  const sections: DocsSection[] = [
    {
      id: 'accounts',
      title: t('accounts.title'),
      headMeta: t('accounts.meta', { count: allowance }),
      content: (
        <>
          <P>{t('accounts.intro', { count: allowance })}</P>
          <Callout>{renderInlineCode(t('accounts.callout', { count: allowance }))}</Callout>
          <Sub>{t('accounts.crossingTitle')}</Sub>
          <P>{t('accounts.crossingBody')}</P>
          <List
            marker="chevron"
            items={[
              t('accounts.cardOnFile'),
              t('accounts.noCard'),
              t('accounts.disconnect'),
            ]}
          />
          <Sub>{t('accounts.ceilingTitle')}</Sub>
          <P>{t('accounts.ceilingBody', { count: ceiling })}</P>
        </>
      ),
    },
    // Absent while nothing is metered — see the docblock. `PLAN_LIMITS` is the
    // trigger, so this returns on its own rather than on someone remembering.
    ...(postsMetered
      ? [
          {
            id: 'posts',
            title: t('posts.title'),
            headMeta: t('posts.metaMetered'),
            content: <P>{t('posts.introMetered')}</P>,
          },
        ]
      : []),
    {
      id: 'media',
      title: t('media.title'),
      content: (
        <>
          <P>{t('media.intro')}</P>
          <List
            marker="chevron"
            items={[
              t('media.image', { size: formatFileSize(MAX_IMAGE_UPLOAD_BYTES) }),
              t('media.video', { size: formatFileSize(MAX_VIDEO_PDF_UPLOAD_BYTES) }),
            ]}
          />
          <Callout>
            {renderInlineCode(t('media.platformNote'))}{' '}
            <Link href="/docs/platforms" className="text-flame underline hover:no-underline">
              {t('media.platformLink')}
            </Link>
            .
          </Callout>
        </>
      ),
    },
    {
      id: 'lifecycle',
      title: t('lifecycle.title'),
      content: (
        <>
          <P>{t('lifecycle.intro')}</P>
          <ToolTable
            headers={{ name: t('lifecycle.colStatus'), desc: t('lifecycle.colMeaning') }}
            rows={statusRows}
          />
          <Sub>{t('lifecycle.failedTitle')}</Sub>
          <P>{renderInlineCode(t('lifecycle.failedBody'))}</P>
        </>
      ),
    },
  ]

  return (
    <>
      <StructuredData
        data={breadcrumbStructuredData([
          { name: t('header.breadcrumbRoot'), url: `${siteConfig.url}${localePath}/docs` },
          { name: t('header.breadcrumbCurrent'), url: `${siteConfig.url}${localePath}/docs/limits` },
        ])}
      />
      <DocsPageLayout
        eyebrow={t('header.eyebrow')}
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        lastUpdated={t('header.lastUpdated')}
        lastUpdatedLabel={locale === 'es' ? 'Actualizado' : 'Updated'}
        breadcrumb={[{ label: t('header.breadcrumbRoot'), href: '/docs' }, t('header.breadcrumbCurrent')]}
        metaChips={[
          { label: t('header.chips.allowanceLabel'), value: allowance },
          ...(postsMetered
            ? []
            : [{ label: t('header.chips.postsLabel'), value: t('header.chips.postsValue') }]),
          { label: t('header.chips.sourceLabel'), value: t('header.chips.sourceValue'), dot: true },
        ]}
        tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
        sectionNav={docsSectionNav(locale, '/docs/limits')}
        sectionNavLabel={locale === 'es' ? 'Documentación' : 'Documentation'}
        tocHelp={{ title: t('header.tocHelp.title'), body: t('header.tocHelp.body') }}
        sections={sections}
        contactEmail="iker.gonzalez@antwork.io"
        contactFormLabel={t('contact.formCta')}
        contactTitle={t('contact.title')}
        contactSubtitle={t('contact.subtitle')}
        contactLocation={t('contact.location')}
        contactSectionLabel={t('contact.title')}
        crossLinks={[
          { href: '/docs', label: t('crossLinks.index') },
          { href: '/docs/platforms', label: t('crossLinks.platforms') },
          { href: '/pricing', label: t('crossLinks.pricing') },
          { href: '/docs/mcp', label: t('crossLinks.mcp') },
        ]}
      />
    </>
  )
}
