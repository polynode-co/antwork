import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  Callout,
  ToolTable,
  renderInlineCode,
} from '@/components/docs/docs-page-layout'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { API_KEY_SCOPES } from '@/lib/api-keys/types'
import { PLANS } from '@/lib/billing/entitlements'
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { getPlatformSpecs, getRequiredMediaTypes } from '@/lib/platforms/common/media-specs'
import { ZAPIER_INVITE_URL } from '@/lib/zapier'

/**
 * How to connect and use the Antwork app on Zapier (`integrations/zapier/`).
 *
 * Zapier's directory review asks for a public help page; this is it, and the
 * API key field's help text in the Zapier app links here. Every claim comes
 * from that integration's code: the step names are its `display.label`s, the
 * error rows are the codes `lib/errors.js` gives hints for.
 *
 * Nothing numeric is typed here. The free allowance, the scheduling horizon,
 * the scopes, the network list and which networks need media are all read from
 * the modules the product enforces them with.
 *
 * The beta wording and the invite CTA hang off `ZAPIER_INVITE_URL`: set it to
 * `null` once the app is listed and the page reads as generally available.
 */

export const revalidate = 3600

const HREF = '/docs/zapier'
const CONTACT_EMAIL = 'iker.gonzalez@antwork.io'

/** `renderInlineCode` plus `**bold**`, for the UI paths in the steps. */
function rich(text: string): React.ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={i} className="font-semibold text-ink">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={i}>{renderInlineCode(part)}</React.Fragment>
    ),
  )
}

/** "A, B and C". `Intl.ListFormat` is not in this project's TS lib. */
function joinList(items: string[], and: string): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')}${and}${items[items.length - 1]}`
}

const linkClass = 'text-flame underline hover:no-underline'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsZapier.meta')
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

export default async function ZapierDocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsZapier')
  const isEs = locale === 'es'
  // `localePrefix` is `as-needed`, so only `es` carries one.
  const localePath = isEs ? '/es' : ''
  const and = isEs ? ' y ' : ' and '
  const invite = ZAPIER_INVITE_URL

  const platforms = Object.keys(PLATFORM_TEXT_LIMITS)
  const networkList = joinList(platforms.map((p) => getPlatformSpecs(p)?.displayName ?? p), and)
  const mediaList = joinList(
    platforms
      .map((p) => ({ name: getPlatformSpecs(p)?.displayName ?? p, types: getRequiredMediaTypes(p) }))
      .filter((p) => p.types.length > 0)
      .map((p) => `${p.name} (${p.types.includes('image') ? t('errors.imageOrVideo') : t('errors.video')})`),
    and,
  )

  const stepHeaders = { name: t('overview.headers.name'), desc: t('overview.headers.desc') }
  const stepRow = (name: string, key: string) => ({ name, desc: t(`overview.steps.${key}`) })

  const faqItems = [
    { question: t('faq.free.q'), answer: t('faq.free.a', { ...PLAN_COPY_VARS, count: String(PLANS.free.accounts) }) },
    { question: t('faq.approval.q'), answer: t('faq.approval.a') },
    { question: t('faq.networks.q'), answer: t('faq.networks.a', { list: networkList }) },
    { question: t('faq.several.q'), answer: t('faq.several.a') },
  ]

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: t('overview.title'),
      content: (
        <>
          <P>{t('overview.body')}</P>
          <Sub>{t('overview.triggersTitle')}</Sub>
          <ToolTable headers={stepHeaders} rows={[stepRow('New Published Post', 'newPublishedPost')]} />
          <Sub>{t('overview.actionsTitle')}</Sub>
          <ToolTable
            headers={stepHeaders}
            rows={[
              stepRow('Create Draft Post', 'createDraftPost'),
              stepRow('Schedule Post', 'schedulePost'),
              stepRow('Publish Post Now (Goes Public)', 'publishPost'),
            ]}
          />
          <Sub>{t('overview.searchTitle')}</Sub>
          <ToolTable headers={stepHeaders} rows={[stepRow('Find Post', 'findPost')]} />
        </>
      ),
    },
    {
      id: 'access',
      title: t('access.title'),
      content: (
        <>
          {invite ? (
            <>
              <Callout>{t('access.inviteBody')}</Callout>
              <P>
                <a href={invite} target="_blank" rel="noreferrer" className={linkClass}>
                  {t('access.link')}
                </a>
              </P>
            </>
          ) : (
            <P>{t('access.publicBody')}</P>
          )}
          <P>
            {t('access.accountNote')}{' '}
            <Link href="/login" className={linkClass}>
              {t('access.signup')}
            </Link>
          </P>
        </>
      ),
    },
    {
      id: 'connect',
      title: t('connect.title'),
      content: (
        <>
          <P>{t('connect.intro')}</P>
          <ol className="flex flex-col gap-2.5 list-decimal pl-5 font-sans text-[14.5px] leading-[23px] text-ink-soft marker:text-flame marker:font-mono">
            <li>{rich(t('connect.step1'))}</li>
            <li>{rich(t('connect.step2'))}</li>
            <li>{rich(t('connect.step3'))}</li>
          </ol>
          <Sub>{t('connect.scopesTitle')}</Sub>
          <P>{renderInlineCode(t('connect.scopesBody'))}</P>
          <ToolTable
            headers={{ name: t('connect.scopeHeaders.name'), desc: t('connect.scopeHeaders.desc') }}
            rows={API_KEY_SCOPES.map((scope) => ({ name: scope, desc: t(`connect.scopes.${scope}`) }))}
          />
          <Callout>{t('connect.callout')}</Callout>
          <P>
            <Link href="/docs/api/keys" className={linkClass}>
              {t('help.keys')}
            </Link>
          </P>
        </>
      ),
    },
    {
      id: 'steps',
      title: t('behavior.title'),
      content: (
        <>
          <Sub>{t('behavior.draftTitle')}</Sub>
          <List
            items={['draft1', 'draft2', 'draft3', 'draft4', 'draft5'].map((k) => renderInlineCode(t(`behavior.${k}`)))}
          />
          <Sub>{t('behavior.scheduleTitle')}</Sub>
          <P>{t('behavior.schedule', { days: String(MAX_SCHEDULE_DAYS) })}</P>
          <Sub>{t('behavior.publishTitle')}</Sub>
          <P>{t('behavior.publish')}</P>
          <Sub>{t('behavior.findTitle')}</Sub>
          <P>{t('behavior.find')}</P>
          <Sub>{t('behavior.triggerTitle')}</Sub>
          <P>{t('behavior.trigger')}</P>
          <Sub>{t('behavior.tiktokTitle')}</Sub>
          <Callout>{t('behavior.tiktok')}</Callout>
          <Sub>{t('behavior.repeatsTitle')}</Sub>
          <P>{t('behavior.repeats')}</P>
          <List items={[t('behavior.repeats1'), t('behavior.repeats2')]} />
        </>
      ),
    },
    {
      id: 'errors',
      title: t('errors.title'),
      content: (
        <>
          <P>{t('errors.intro')}</P>
          <ToolTable
            headers={{ name: t('errors.headers.name'), desc: t('errors.headers.desc') }}
            rows={[
              { name: 'insufficient_scope', desc: t('errors.rows.insufficientScope') },
              { name: '401', desc: t('errors.rows.unauthorized') },
              { name: '429', desc: t('errors.rows.rateLimited') },
              { name: 'text_too_long', desc: t('errors.rows.textTooLong') },
              { name: 'media_required', desc: t('errors.rows.mediaRequired', { list: mediaList }) },
              { name: 'tiktok_choices_needed', desc: t('errors.rows.tiktok') },
              { name: 'pinterest_board_required', desc: t('errors.rows.pinterest') },
              { name: 'token_invalid', desc: t('errors.rows.tokenInvalid') },
              { name: 'subscription_inactive', desc: t('errors.rows.subscription') },
              { name: 'idempotency_in_flight', desc: t('errors.rows.inFlight') },
            ]}
          />
          <P>{t('errors.limitsBody')}</P>
          <List
            items={[
              <Link key="platforms" href="/docs/platforms" className={linkClass}>
                {t('errors.platformsLink')}
              </Link>,
              <Link key="api" href="/docs/api" className={linkClass}>
                {t('errors.limitsLink')}
              </Link>,
            ]}
          />
        </>
      ),
    },
    {
      id: 'questions',
      title: t('faq.title'),
      headMeta: String(faqItems.length),
      content: <FaqAccordion items={faqItems} />,
    },
    {
      id: 'help',
      title: t('help.title'),
      content: (
        <>
          <P>{t('help.body')}</P>
          <List
            items={[
              <Link key="api" href="/docs/api" className={linkClass}>
                {t('help.api')}
              </Link>,
              <Link key="terms" href="/terms" className={linkClass}>
                {t('help.terms')}
              </Link>,
              <Link key="privacy" href="/privacy" className={linkClass}>
                {t('help.privacy')}
              </Link>,
            ]}
          />
          <P>
            {t('help.support')}{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>
              {CONTACT_EMAIL}
            </a>
            .
          </P>
        </>
      ),
    },
  ]

  return (
    <>
      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Docs', url: `${siteConfig.url}${localePath}/docs` },
          { name: t('header.title'), url: `${siteConfig.url}${localePath}${HREF}` },
        ])}
      />
      <StructuredData data={faqStructuredData(faqItems)} />
      <DocsPageLayout
        href={HREF}
        locale={locale}
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        metaChips={[
          {
            label: t('header.chips.statusLabel'),
            value: invite ? t('header.chips.statusInvite') : t('header.chips.statusPublic'),
            dot: true,
          },
          { label: t('header.chips.authLabel'), value: t('header.chips.authValue') },
        ]}
        heroCta={invite ? { href: invite, label: t('header.cta') } : undefined}
        tocHeaderLabel={isEs ? 'En esta página' : 'On this page'}
        sections={sections}
        contactEmail={CONTACT_EMAIL}
        crossLinks={[
          { href: '/docs/api', label: t('crossLinks.api') },
          { href: '/docs/platforms', label: t('crossLinks.platforms') },
          { href: '/automate/zapier', label: t('crossLinks.automate') },
        ]}
      />
    </>
  )
}
