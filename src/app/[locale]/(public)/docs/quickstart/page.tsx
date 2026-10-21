import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { createPostSamples, simpleSamples } from '@/components/docs/api-docs'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { CHATGPT_APP_URL } from '@/lib/mcp-install'

/**
 * Quickstart: four REST calls, from a new key to a saved draft.
 *
 * The third call is a draft on purpose. `draft: true` sends nothing and needs
 * only the `write` scope, so a first run against a real account cannot put
 * anything on anyone's feed. Every request and response shape here is the one
 * the endpoint pages document; this page only puts them in order.
 */
export const revalidate = 3600

const HREF = '/docs/quickstart'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsQuickstart.meta')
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

export default async function QuickstartPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsQuickstart')
  const localePath = locale === 'es' ? '/es' : ''

  const sections: DocsSection[] = [
    {
      id: 'key',
      title: t('key.title'),
      content: (
        <>
          <P>{renderInlineCode(t('key.body'))}</P>
          <Link href="/home?to=api-keys" className={raisedButtonClass('primary', 'sm', 'self-start')}>
            {t('key.cta')}
            <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
          </Link>
          <Pre label="Shell">{`export ANTWORK_API_KEY="ak_a1b2c3d4e5f6a7b8_<secret>"`}</Pre>
        </>
      ),
    },
    {
      id: 'accounts',
      title: t('accounts.title'),
      content: (
        <>
          <P>{renderInlineCode(t('accounts.body'))}</P>
          <CodeTabs samples={simpleSamples('GET', '/accounts', 'accounts')} />
        </>
      ),
    },
    {
      id: 'draft',
      title: t('draft.title'),
      content: (
        <>
          <P>{renderInlineCode(t('draft.body'))}</P>
          <CodeTabs
            samples={createPostSamples({ accounts: ['acc_linkedin'], text: 'Hello from the Antwork API.', draft: true })}
          />
        </>
      ),
    },
    {
      id: 'check',
      title: t('check.title'),
      content: (
        <>
          <P>{renderInlineCode(t('check.body'))}</P>
          <CodeTabs samples={simpleSamples('GET', '/posts/pQ7x...', 'post')} />
          <Callout>
            {renderInlineCode(t('mcpCallout'))}{' '}
            <a href={CHATGPT_APP_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2 hover:text-flame">
              {t('chatgptListing')}
            </a>{' '}
            <Link href="/docs/mcp" className="font-semibold underline underline-offset-2 hover:text-flame">
              MCP →
            </Link>
          </Callout>
        </>
      ),
    },
  ]

  return (
    <>
      <DocsPageLayout
        href={HREF}
        locale={locale}
        title={t('title')}
        subtitle={t('subtitle')}
        sections={sections}
        contactEmail="iker.gonzalez@antwork.io"
      />
      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
          { name: 'Docs', url: `${siteConfig.url}${localePath}/docs` },
          { name: t('title'), url: `${siteConfig.url}${localePath}${HREF}` },
        ])}
      />
    </>
  )
}
