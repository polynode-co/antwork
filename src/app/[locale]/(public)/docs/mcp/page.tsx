import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import { Link } from '@/i18n/routing'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  Callout,
  Code,
  Pre,
  ToolTable,
} from '@/components/docs/docs-page-layout'
import { McpClientGrid } from '@/components/docs/mcp-client-grid'

// Cache for an hour — docs change slowly.
export const revalidate = 3600

const SERVER_URL = 'https://api.antwork.io/mcp'

interface ToolRow {
  name: string
  kind?: 'read' | 'write' | 'destructive'
  desc: string
}
type ScopeRow = ToolRow
interface AppRow {
  tools: string
  name: string
  desc: string
}
interface TroubleshootItem {
  title: string
  body: string
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: '/docs/mcp',
    noIndex: isDev,
  })
}

// Splits a translated string on backticks so we can render `code`-marked
// fragments as <Code> while keeping plain prose around them. Translators
// can write "Run `tools/list` to see the schemas" in either locale and the
// inline rendering stays correct.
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

export default async function McpDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp')

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: t('overview.title'),
      content: (
        <>
          <P>
            {t('overview.intro').split('Model Context Protocol').map((chunk, i, arr) => (
              <React.Fragment key={i}>
                {chunk}
                {i < arr.length - 1 && (
                  <Link
                    href="/connect"
                    className="text-[#FF6D1F] underline hover:no-underline"
                  >
                    {t('overview.introLinkLabel')}
                  </Link>
                )}
              </React.Fragment>
            ))}
          </P>
          <Sub>{t('overview.whatYouCanDoTitle')}</Sub>
          <List items={t.raw('overview.capabilities') as string[]} />
          <Sub>{t('overview.serverUrlTitle')}</Sub>
          <Pre>{SERVER_URL}</Pre>
          <P>
            {t('overview.serverUrlNote1')}
            <a href="#authentication" className="text-[#FF6D1F] underline hover:no-underline">
              {t('overview.serverUrlNoteLink')}
            </a>
            {t('overview.serverUrlNote2')}
          </P>
        </>
      ),
    },
    {
      id: 'quick-start',
      title: t('quickStart.title'),
      content: (
        <>
          <P>{t('quickStart.intro')}</P>

          {/* The install steps live on the per-client pages, not here.
              This page used to render all eight blocks inline, which put the
              same content on nine URLs competing for the same queries — and
              buried each client's steps two thirds of the way down a long
              reference. The grid is also the only crawlable path into those
              pages: they are a dynamic route, so nothing else links to them. */}
          <P>{t('quickStart.perClientIntro')}</P>
          <McpClientGrid />

          <Callout>
            <strong>{t('callouts.signupFirstStrong')}</strong>{' '}
            {t('callouts.signupFirst')
              .replace('antwork.io/connect', '__SIGNUP_LINK__')
              .split('__SIGNUP_LINK__')
              .map((chunk, i, arr) => (
                <React.Fragment key={i}>
                  {chunk}
                  {i < arr.length - 1 && (
                    <Link
                      href="/connect"
                      className="text-[#FF6D1F] underline hover:no-underline"
                    >
                      antwork.io/connect
                    </Link>
                  )}
                </React.Fragment>
              ))}
          </Callout>
        </>
      ),
    },
    {
      id: 'authentication',
      title: t('authentication.title'),
      content: (
        <>
          <P>{renderInlineCode(t('authentication.intro'))}</P>

          <Sub>{t('authentication.scopesTitle')}</Sub>
          <P>{t('authentication.scopesIntro')}</P>
          <ToolTable
            rows={(t.raw('authentication.scopes') as ScopeRow[]).map((s) => ({
              ...s,
              desc: s.desc, // backticks in desc are rendered via ToolTable's plain string — keep simple
            }))}
          />

          <Sub>{t('authentication.lifecycleTitle')}</Sub>
          <List
            items={(t.raw('authentication.lifecycle') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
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
      id: 'tools',
      title: t('tools.title'),
      content: (
        <>
          <P>{renderInlineCode(t('tools.intro'))}</P>

          <Sub>{t('tools.categories.identity.title')}</Sub>
          <ToolTable rows={t.raw('tools.categories.identity.rows') as ToolRow[]} />

          <Sub>{t('tools.categories.social.title')}</Sub>
          <ToolTable rows={t.raw('tools.categories.social.rows') as ToolRow[]} />

          <Sub>{t('tools.categories.postsRead.title')}</Sub>
          <ToolTable rows={t.raw('tools.categories.postsRead.rows') as ToolRow[]} />

          <Sub>{t('tools.categories.postsWrite.title')}</Sub>
          <ToolTable rows={t.raw('tools.categories.postsWrite.rows') as ToolRow[]} />

          <Sub>{t('tools.categories.publishing.title')}</Sub>
          <ToolTable rows={t.raw('tools.categories.publishing.rows') as ToolRow[]} />

          <Sub>{t('tools.categories.analytics.title')}</Sub>
          <ToolTable rows={t.raw('tools.categories.analytics.rows') as ToolRow[]} />

          <Sub>{t('tools.categories.media.title')}</Sub>
          <ToolTable rows={t.raw('tools.categories.media.rows') as ToolRow[]} />

          <Callout>{renderInlineCode(t('callouts.toolSchemas'))}</Callout>
        </>
      ),
    },
    {
      id: 'mcp-apps',
      title: t('mcpApps.title'),
      content: (
        <>
          <P>
            {t('mcpApps.intro1')}
            <a
              href="https://github.com/modelcontextprotocol/ext-apps"
              target="_blank"
              rel="noreferrer"
              className="text-[#FF6D1F] underline hover:no-underline"
            >
              {t('mcpApps.introLinkLabel')}
            </a>
            {t('mcpApps.intro2')}
          </P>
          <List
            items={(t.raw('mcpApps.apps') as AppRow[]).map((app, i) => (
              <React.Fragment key={i}>
                {renderInlineCode(app.tools)} → <strong>{app.name}</strong>: {app.desc}
              </React.Fragment>
            ))}
          />
          <P>{t('callouts.rawOutput')}</P>
        </>
      ),
    },
    {
      id: 'troubleshooting',
      title: t('troubleshooting.title'),
      content: (
        <>
          {(t.raw('troubleshooting.items') as TroubleshootItem[]).map((item, i) => (
            <React.Fragment key={i}>
              <Sub>{item.title}</Sub>
              <P>{renderInlineCode(item.body)}</P>
            </React.Fragment>
          ))}
        </>
      ),
    },
    {
      id: 'limits',
      title: t('limits.title'),
      content: (
        <>
          <List
            items={(t.raw('limits.items') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
          />
          <P>
            {t('limits.footer1')}
            <Link
              href="/pricing"
              className="text-[#FF6D1F] underline hover:no-underline"
            >
              {t('limits.footerLinkLabel')}
            </Link>
            {t('limits.footer2')}
          </P>
        </>
      ),
    },
    {
      id: 'changelog',
      title: t('changelog.title'),
      content: (
        <>
          <Sub>{t('changelog.v1Title')}</Sub>
          <P>{t('changelog.v1Intro')}</P>
          <List
            items={(t.raw('changelog.v1Items') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
          />
        </>
      ),
    },
  ]

  return (
    <DocsPageLayout
      eyebrow={t('header.eyebrow')}
      title={t('header.title')}
      subtitle={t('header.subtitle')}
      lastUpdated={t('header.lastUpdated')}
      lastUpdatedLabel={locale === 'es' ? 'Última actualización' : 'Last updated'}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sections={sections}
      contactEmail="iker.gonzalez@antwork.io"
      contactTitle={t('contact.title')}
      contactSubtitle={t('contact.subtitle')}
      contactLocation={t('contact.location')}
      contactSectionLabel={t('contact.title')}
      crossLinks={[
        { href: '/docs', label: t('crossLinks.index') },
        { href: '/automate', label: t('crossLinks.automate') },
        { href: '/socials', label: t('crossLinks.socials') },
        { href: '/docs/cli', label: t('crossLinks.cli') },
        { href: '/connect', label: t('crossLinks.marketing') },
        { href: '/privacy', label: t('crossLinks.privacy') },
        { href: '/terms', label: t('crossLinks.terms') },
      ]}
    />
  )
}
