import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import { DAILY_CALL_LIMIT } from '@/lib/api-v1/rate-limit'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  ToolTable,
  Callout,
  renderInlineCode,
} from '@/components/docs/docs-page-layout'
import { Link } from '@/i18n/routing'

/**
 * How a client gets a token, and why there is no other way to get one.
 *
 * Split out of `/docs/mcp` §Authentication, which was 243 words two thirds of
 * the way down a 1,755-word page. The endpoint table and the registration flow
 * are new: a third party can register a client and drive `/mcp` on behalf of a
 * consenting user, and until now nothing said so anywhere.
 *
 * Everything here is read off `agent-service/app/oauth/router.py` — the
 * discovery documents it serves are the authority, and a client that reads
 * them needs none of this prose.
 */

export const revalidate = 3600

interface Row {
  name: string
  desc: string
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsMcp.pages.auth')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('metaTitle'),
    description: t('metaDescription'),
    type: 'docs',
    path: '/docs/mcp/auth',
    noIndex: isDev,
  })
}

export default async function McpAuthPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp')
  const p = createTranslator(messages, 'docsMcp.pages.auth')

  const scopeRows = t.raw('authentication.scopes') as { name: string; kind?: string; desc: string }[]
  const endpoints = p.raw('endpoints') as Row[]

  const sections: DocsSection[] = [
    {
      id: 'scopes',
      title: t('authentication.scopesTitle'),
      headMeta: t('toc.scopes', { count: String(scopeRows.length) }),
      content: (
        <>
          <P>{renderInlineCode(t('authentication.intro'))}</P>
          {/* Self-hosters sign in through this same consent screen (the
              relay option on it); the steps live on the self-hosting page. */}
          <Callout>
            <strong>{t('callouts.selfHostedStrong')}</strong> {t('callouts.selfHosted')}{' '}
            <Link
              href="/docs/self-hosting#connect-your-instance"
              className="text-[#FF6D1F] underline hover:no-underline"
            >
              {t('callouts.selfHostedLink')}
            </Link>
          </Callout>
          <P>{t('authentication.scopesIntro')}</P>
          <ToolTable
            rows={scopeRows as never}
            headers={{
              name: t('authentication.tableHeaders.name'),
              kind: t('authentication.tableHeaders.kind'),
              desc: t('authentication.tableHeaders.desc'),
            }}
          />
          <Sub>{t('authentication.lifecycleTitle')}</Sub>
          <List
            items={(t.raw('authentication.lifecycle') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
          />
        </>
      ),
    },
    {
      id: 'endpoints',
      title: p('endpointsTitle'),
      headMeta: String(endpoints.length),
      content: (
        <>
          <P>{renderInlineCode(p('endpointsIntro'))}</P>
          <ToolTable
            rows={endpoints as never}
            headers={{
              name: t('authentication.tableHeaders.name'),
              desc: t('authentication.tableHeaders.desc'),
            }}
          />
          <Sub>{t('authentication.discoveryTitle')}</Sub>
          <List
            items={(t.raw('authentication.discovery') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
          />
        </>
      ),
    },
    {
      id: 'register',
      title: p('dcrTitle'),
      content: (
        <>
          <P>{renderInlineCode(p('dcrBody'))}</P>
          <Sub>{p('noCiTitle')}</Sub>
          <P>{renderInlineCode(p('noCiBody'))}</P>
          <P>{renderInlineCode(p('keyPolicyBody', { daily: DAILY_CALL_LIMIT.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US') }))}</P>
        </>
      ),
    },
  ]

  return (
    <DocsPageLayout
      href="/docs/mcp/auth"
      locale={locale}
      title={p('title')}
      subtitle={p('subtitle')}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sections={sections}
      contactEmail="iker.gonzalez@antwork.io"
    />
  )
}
