import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, type DocsSection, P, Sub, List, Callout, ToolTable, renderInlineCode } from '@/components/docs/docs-page-layout'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { DRAFT_DELAY_SECONDS, RECONNECT_REPEAT_MS, SLACK_SCOPES } from '@/lib/slack/types'
import { SLACK_PUBLISH_USER_SCOPES } from '@/lib/platforms/slack/api'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs'

/**
 * How to connect Slack and what Antwork posts there (`src/lib/slack/`).
 *
 * The Slack Marketplace listing asks for a public help page with install
 * steps, support and privacy; this is it. Every claim comes from the Slack
 * module: the delay before a draft is posted, how often a reconnect repeats
 * and the permissions are read from `src/lib/slack/types.ts`.
 */

export const revalidate = 3600

const HREF = '/docs/slack'
const CONTACT_EMAIL = 'iker.gonzalez@antwork.io'
const linkClass = 'text-flame underline hover:no-underline'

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

const Steps = ({ items }: { items: string[] }) => (
  <ol className="flex flex-col gap-2.5 list-decimal pl-5 font-sans text-[14.5px] leading-[23px] text-ink-soft marker:text-flame marker:font-mono">
    {items.map((s, i) => (
      <li key={i}>{rich(s)}</li>
    ))}
  </ol>
)

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsSlack.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'
  return generatePageMetadata({ locale, title: t('title'), description: t('description'), type: 'docs', path: HREF, noIndex: isDev })
}

export default async function SlackDocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsSlack')
  const isEs = locale === 'es'
  const localePath = isEs ? '/es' : ''
  const minutes = String(Math.round(DRAFT_DELAY_SECONDS / 60))
  const hours = String(Math.round(RECONNECT_REPEAT_MS / 3_600_000))

  const slackSpecs = getPlatformSpecs('slack')
  const slackFacts = {
    chars: PLATFORM_TEXT_LIMITS.slack.toLocaleString(isEs ? 'es-ES' : 'en-US'),
    files: String(slackSpecs?.maxTotalItems ?? ''),
    size: slackSpecs?.mediaTypes.image?.maxSizeHuman ?? '',
  }
  const eventHeaders = { name: t('overview.headers.name'), desc: t('overview.headers.desc') }
  const eventRow = (key: string) => ({ name: t(`overview.events.${key}.name`), desc: t(`overview.events.${key}.desc`, { minutes, hours }) })

  const faqItems = ['plans', 'publish', 'channels', 'text', 'remove'].map((k) => ({
    question: t(`faq.${k}.q`),
    answer: t(`faq.${k}.a`),
  }))

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: t('overview.title'),
      content: (
        <>
          <P>{t('overview.body')}</P>
          <ToolTable headers={eventHeaders} rows={['drafts', 'approvals', 'failures', 'reconnects', 'published'].map(eventRow)} />
          <Callout>{t('overview.callout')}</Callout>
        </>
      ),
    },
    {
      id: 'connect',
      title: t('connect.title'),
      content: (
        <>
          <Sub>{t('connect.appTitle')}</Sub>
          <Steps items={['step1', 'step2', 'step3', 'step4'].map((k) => t(`connect.${k}`))} />
          <Sub>{t('connect.webhookTitle')}</Sub>
          <P>{t('connect.webhookBody')}</P>
          <Steps items={['webhook1', 'webhook2', 'webhook3'].map((k) => t(`connect.${k}`))} />
          <P>{t('connect.who')}</P>
        </>
      ),
    },
    {
      id: 'buttons',
      title: t('buttons.title'),
      content: (
        <>
          <P>{t('buttons.body')}</P>
          <ToolTable
            headers={{ name: t('buttons.headers.name'), desc: t('buttons.headers.desc') }}
            rows={['publish', 'schedule', 'discard', 'approve', 'changes', 'retry'].map((k) => ({
              name: t(`buttons.rows.${k}.name`),
              desc: t(`buttons.rows.${k}.desc`),
            }))}
          />
          <Sub>{t('buttons.whoTitle')}</Sub>
          <List items={['who1', 'who2', 'who3'].map((k) => rich(t(`buttons.${k}`)))} />
          <Sub>{t('buttons.commandTitle')}</Sub>
          <P>{rich(t('buttons.command'))}</P>
        </>
      ),
    },
    {
      id: 'permissions',
      title: t('permissions.title'),
      content: (
        <>
          <P>{t('permissions.body')}</P>
          <ToolTable
            headers={{ name: t('permissions.headers.name'), desc: t('permissions.headers.desc') }}
            rows={SLACK_SCOPES.map((scope) => ({ name: scope, desc: t(`permissions.scopes.${scope.replace(/[:.]/g, '_')}`) }))}
          />
          <Sub>{t('permissions.dataTitle')}</Sub>
          <List items={['data1', 'data2', 'data3', 'data4'].map((k) => t(`permissions.${k}`))} />
        </>
      ),
    },
    {
      id: 'manage',
      title: t('manage.title'),
      content: (
        <>
          <List items={['events', 'test', 'disconnect', 'off'].map((k) => rich(t(`manage.${k}`)))} />
        </>
      ),
    },
    // Slack as a publishing network: not the notifications above, and its
    // own user-token scopes (src/lib/platforms/slack/). Numbers from the
    // rules file the publisher reads.
    {
      id: 'publishing',
      title: t('publishing.title'),
      content: (
        <>
          <P>{t('publishing.body')}</P>
          <Steps items={['step1', 'step2', 'step3'].map((k) => t(`publishing.${k}`))} />
          <List items={['fact1', 'fact2', 'fact3', 'fact4'].map((k) => t(`publishing.${k}`, slackFacts))} />
          <Sub>{t('publishing.scopesTitle')}</Sub>
          <P>{t('publishing.scopesBody')}</P>
          <ToolTable
            headers={{ name: t('permissions.headers.name'), desc: t('permissions.headers.desc') }}
            rows={SLACK_PUBLISH_USER_SCOPES.map((scope) => ({ name: scope, desc: t(`publishing.scopes.${scope.replace(/[:.]/g, '_')}`) }))}
          />
          <P>
            <Link href="/socials/slack" className={linkClass}>
              {t('publishing.more')}
            </Link>
          </P>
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
          <List
            items={[
              <Link key="privacy" href="/privacy" className={linkClass}>
                {t('help.privacy')}
              </Link>,
              <Link key="terms" href="/terms" className={linkClass}>
                {t('help.terms')}
              </Link>,
              <Link key="webhooks" href="/docs/api/webhooks" className={linkClass}>
                {t('help.webhooks')}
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
          { label: t('header.chips.statusLabel'), value: t('header.chips.statusValue'), dot: true },
          { label: t('header.chips.setupLabel'), value: t('header.chips.setupValue') },
        ]}
        tocHeaderLabel={isEs ? 'En esta página' : 'On this page'}
        sections={sections}
        contactEmail={CONTACT_EMAIL}
        crossLinks={[
          { href: '/docs/api/webhooks', label: t('crossLinks.webhooks') },
          { href: '/docs/zapier', label: t('crossLinks.zapier') },
          { href: '/integrations', label: t('crossLinks.integrations') },
        ]}
      />
    </>
  )
}
