import React from 'react'
import { usd } from '@/lib/billing/plan-copy-vars';
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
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
import { SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits'
import { PAID_PLANS, PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'
import {
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_VIDEO_PDF_UPLOAD_BYTES,
  MAX_URL_FETCH_UPLOAD_BYTES,
} from '@/lib/media/upload-limits'
import { formatFileSize } from '@/lib/platforms/common/media-specs'
import { DAILY_POST_CAPS, QUEUED_POST_CAPS } from '@/lib/posts/daily-cap-limits'
import { PLATFORM_BRAND } from '@/components/socials/platform-brand'
import { isGatedPlatform } from '@/lib/platforms/gated'

/**
 * Limits, allowances and the post lifecycle.
 *
 * Same rule as `/docs/platforms`: every number is imported from the constant
 * the server enforces, never typed. The plan figures come from `PLANS`
 * (`plans.json`), the file the account gate, `commitPost` and the pricing page
 * all read, so a page quoting a different figure would be describing a product
 * we do not sell.
 *
 * Deliberately explains what a FAILED post means. A real user scheduled a
 * 4:23 video to YouTube Shorts on 2026-08-30, it failed at midnight against a
 * 3:00 cap, and the only place that said so was the post itself. The limit was
 * published; the consequence of crossing it was not.
 *
 * The page describes the Free/Pro plans. Users still on per-account billing
 * see their own terms in the app; this page is for someone choosing a plan.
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
  const num = (n: number) => n.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US')
  const plan = {
    free: String(PLANS.free.accounts),
    posts: String(PLANS.free.postsPerMonth),
    builder: String(PLANS.builder.accounts),
    business: String(PLANS.business.accounts),
    scale: String(PLANS.scale.accounts),
    agency: String(PLANS.agency.accounts),
    agencyExtra: usd(PLANS.agency.extraAccountMonthlyUsd),
    trial: String(PLANS.trialDays),
  }
  // Media storage per plan, in GB, across every workspace the owner owns.
  const storage = {
    freeStorage: num(PLANS.free.mediaStorageGb),
    builderStorage: num(PLANS.builder.mediaStorageGb),
    businessStorage: num(PLANS.business.mediaStorageGb),
    scaleStorage: num(PLANS.scale.mediaStorageGb),
    agencyStorage: num(PLANS.agency.mediaStorageGb),
  }
  const ceiling = num(SELF_SERVE_ACCOUNT_CEILING)

  // Read from the constant the publish path and `commitPost` both enforce, so
  // the table cannot promise a number the server does not give.
  // A gated network (`platforms/gated.ts`) is never named on a public page.
  const dailyRows = (Object.keys(DAILY_POST_CAPS.free) as Array<keyof typeof DAILY_POST_CAPS.free>).filter((platform) => !isGatedPlatform(platform)).map(
    (platform) => ({
      name: PLATFORM_BRAND[platform]?.name ?? platform,
      // Equal on both tiers (TikTok, Instagram): one figure, so the row never
      // reads as if a paid plan raised it.
      desc:
        DAILY_POST_CAPS.free[platform] === DAILY_POST_CAPS.paid[platform]
          ? t('daily.rowSame', { cap: String(DAILY_POST_CAPS.free[platform]) })
          : t('daily.row', {
              free: String(DAILY_POST_CAPS.free[platform]),
              paid: String(DAILY_POST_CAPS.paid[platform]),
            }),
    })
  )

  const statusRows = (['draft', 'scheduled', 'published', 'failed'] as const).map((status) => ({
    name: status,
    desc: t(`lifecycle.status.${status}`),
  }))

  // X bills Antwork per post, more with a link (`x-allowance.ts`).
  const xRows = PAID_PLANS.map((paid) => ({
    name: PAID_PLAN_NAMES[paid],
    desc: t('x.row', {
      ceiling: num(PLANS[paid].x.fairUsePostsPerMonth as number),
      links: num(PLANS[paid].x.linkPostsPerMonth),
    }),
  }))

  const sections: DocsSection[] = [
    {
      id: 'accounts',
      title: t('accounts.title'),
      headMeta: t('accounts.meta', plan),
      content: (
        <>
          <P>{t('accounts.intro', plan)}</P>
          <Callout>{renderInlineCode(t('accounts.callout', plan))}</Callout>
          <Sub>{t('accounts.crossingTitle')}</Sub>
          <P>{t('accounts.crossingBody', plan)}</P>
          <List
            marker="chevron"
            items={[
              t('accounts.trial', plan),
              t('accounts.paused', plan),
              t('accounts.disconnect'),
            ]}
          />
          <Sub>{t('accounts.ceilingTitle')}</Sub>
          <P>{t('accounts.ceilingBody', { count: ceiling })}</P>
        </>
      ),
    },
    {
      id: 'posts',
      title: t('posts.title'),
      headMeta: t('posts.meta', plan),
      content: (
        <>
          <P>{t('posts.intro', plan)}</P>
          <P>{renderInlineCode(t('posts.refused', plan))}</P>
        </>
      ),
    },
    {
      id: 'daily',
      title: t('daily.title'),
      headMeta: t('daily.meta'),
      content: (
        <>
          <P>{t('daily.intro')}</P>
          <ToolTable headers={{ name: t('daily.colPlatform'), desc: t('daily.colLimit') }} rows={dailyRows} />
          <Sub>{t('daily.whyTitle')}</Sub>
          <P>{t('daily.whyBody')}</P>
          <Sub>{t('daily.refusedTitle')}</Sub>
          <P>{renderInlineCode(t('daily.refusedBody'))}</P>
          <Sub>{t('daily.queueTitle')}</Sub>
          <P>
            {renderInlineCode(
              t('daily.queueBody', {
                free: num(QUEUED_POST_CAPS.free),
                paid: num(QUEUED_POST_CAPS.paid),
              })
            )}
          </P>
          <Sub>{t('daily.spacingTitle')}</Sub>
          <P>{renderInlineCode(t('daily.spacingBody'))}</P>
        </>
      ),
    },
    {
      id: 'x',
      title: t('x.title'),
      headMeta: t('x.meta'),
      content: (
        <>
          <P>{t('x.intro')}</P>
          <ToolTable headers={{ name: t('x.colPlan'), desc: t('x.colLimit') }} rows={xRows} />
          <P>{t('x.credits', { postPack: num(PLANS.xCredits.post.pack), postPrice: usd(PLANS.xCredits.post.usd), pack: num(PLANS.xCredits.link.pack), price: usd(PLANS.xCredits.link.usd) })}</P>
          <Sub>{t('x.refusedTitle')}</Sub>
          <P>{renderInlineCode(t('x.refusedBody'))}</P>
        </>
      ),
    },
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
              t('media.link', { size: formatFileSize(MAX_URL_FETCH_UPLOAD_BYTES) }),
            ]}
          />
          <Sub>{t('media.storageTitle')}</Sub>
          <P>{t('media.storage', storage)}</P>
          <P>{renderInlineCode(t('media.storageRefused'))}</P>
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
        href="/docs/limits"
        locale={locale}
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        metaChips={[
          { label: t('header.chips.allowanceLabel'), value: plan.free },
          { label: t('header.chips.postsLabel'), value: t('header.chips.postsValue', plan) },
          { label: t('header.chips.sourceLabel'), value: t('header.chips.sourceValue'), dot: true },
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
        crossLinks={[
          { href: '/pricing', label: t('crossLinks.pricing') },
        ]}
      />
    </>
  )
}
