import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsSectionNav } from '@/lib/docs-surfaces'
import { Link } from '@/i18n/routing'
import { MCP_TOOL_COUNT } from '@/lib/mcp-tool-count'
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
import { ToolCatalog, type ToolCategory } from '@/components/docs/tool-catalog'
import { McpClientGrid } from '@/components/docs/mcp-client-grid'
import { MCP_CLIENTS } from '@/lib/mcp-install'

// Cache for an hour — docs change slowly.
/**
 * What this page no longer publishes, and why it should not come back.
 *
 * §Limits & quotas listed five bullets. Two of them described enforcement that
 * does not exist: a "60 tool calls / minute / workspace" soft limit returning
 * HTTP 429 with `Retry-After` (there is no limiter, no 429 and no `Retry-After`
 * anywhere in agent-service), and a "1 year max horizon" on scheduled posts
 * (nothing validates an upper bound — `create_post` and `schedule_post` check
 * only that the time parses and is in the future). A third restated the upload
 * ceilings that `/docs/limits` derives from the constants, hand-typed here so
 * it could drift from them. The footer offered "Pro and Business plans" with
 * "higher monthly allowances" for image generation, voice-profile refresh and
 * brand extraction — four things that no longer exist, on two plans we do not
 * sell.
 *
 * That is the same failure #1049 deleted `PLATFORM_MEDIA_SPECIFICATIONS.md`
 * for: a page asserting rules the server does not apply. The section now points
 * at the two pages whose numbers are read from what is enforced, and keeps only
 * the token lifetimes, which are this surface's own.
 *
 * The changelog is gone too. One entry, dated May 2026, wrong in three of its
 * four bullets by August: 35 tools against 38 registered, "four MCP Apps"
 * against five, voice profiles as a tool category after the whole module was
 * deleted, and per-platform `accountResults` after the single-account
 * migration removed that shape. Nothing had updated it in four months, which is
 * the honest measure of whether it was going to be maintained.
 */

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

  // One source for the catalog: the tables, the tab counts, the "TOOLS" chip
  // and both "N tools" notes all read these rows, so a tool added to the
  // message catalogue changes every number on the page at once.
  const CATEGORY_IDS = [
    'identity',
    'social',
    'postsRead',
    'postsWrite',
    'publishing',
    'analytics',
    'media',
  ] as const

  const toolCategories: ToolCategory[] = CATEGORY_IDS.map((id) => ({
    id,
    title: t(`tools.categories.${id}.title`),
    tab: t(`tools.categories.${id}.tab`),
    rows: t.raw(`tools.categories.${id}.rows`) as ToolRow[],
  }))
  // Same number as `/docs/mcp/<client>` quotes, from the same module.
  const toolCount = String(MCP_TOOL_COUNT)

  const scopeRows = t.raw('authentication.scopes') as ScopeRow[]
  const appRows = t.raw('mcpApps.apps') as AppRow[]
  const troubleshootItems = t.raw('troubleshooting.items') as TroubleshootItem[]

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
                    href="/automate"
                    className="text-flame underline hover:no-underline"
                  >
                    {t('overview.introLinkLabel')}
                  </Link>
                )}
              </React.Fragment>
            ))}
          </P>
          <Sub>{t('overview.whatYouCanDoTitle')}</Sub>
          <List marker="check" items={t.raw('overview.capabilities') as string[]} />
          <Pre
            label={t('overview.serverUrlTitle')}
            copyValue={SERVER_URL}
            copyLabel={t('header.copyLabel')}
            copiedLabel={t('header.copiedLabel')}
          >
            {SERVER_URL}
          </Pre>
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
      tocMeta: t('toc.clients', { count: String(MCP_CLIENTS.length) }),
      content: (
        <>
          <P>{t('quickStart.intro')}</P>

          {/* The install steps live on `/automate/<client>`, not here. This
              page used to render all eight blocks inline, which put the same
              content on nine URLs competing for the same queries and buried
              each client's steps two thirds of the way down a long reference.
              The grid pointed at `/docs/mcp/<client>` until those were retired
              into the automate hubs — same eight clients, same array, one page
              each instead of two. */}
          <P>{t('quickStart.perClientIntro')}</P>
          <McpClientGrid />

          <Callout>
            <strong>{t('callouts.signupFirstStrong')}</strong>{' '}
            {t('callouts.signupFirst')
              .replace('antwork.io/login', '__SIGNUP_LINK__')
              .split('__SIGNUP_LINK__')
              .map((chunk, i, arr) => (
                <React.Fragment key={i}>
                  {chunk}
                  {i < arr.length - 1 && (
                    <Link
                      href="/login"
                      className="text-[#FF6D1F] underline hover:no-underline"
                    >
                      antwork.io/login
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
      tocMeta: t('toc.scopes', { count: String(scopeRows.length) }),
      content: (
        <>
          <P>{renderInlineCode(t('authentication.intro'))}</P>

          <Sub>{t('authentication.scopesTitle')}</Sub>
          <P>{t('authentication.scopesIntro')}</P>
          <ToolTable
            rows={scopeRows}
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
      headMeta: t('tools.headMeta', {
        tools: toolCount,
        categories: String(toolCategories.length),
      }),
      tocMeta: t('toc.tools', { count: toolCount }),
      content: (
        <>
          <P>{renderInlineCode(t('tools.intro'))}</P>
          <ToolCatalog
            categories={toolCategories}
            allLabel={t('tools.allLabel')}
            filterPlaceholder={t('tools.filterPlaceholder')}
            emptyLabel={t('tools.noMatches')}
            headers={{
              name: t('tools.tableHeaders.name'),
              kind: t('tools.tableHeaders.kind'),
              desc: t('tools.tableHeaders.desc'),
            }}
          />
          <Callout>{renderInlineCode(t('callouts.toolSchemas'))}</Callout>
        </>
      ),
    },
    {
      id: 'mcp-apps',
      title: t('mcpApps.title'),
      tocMeta: t('toc.panels', { count: String(appRows.length) }),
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
            items={appRows.map((app, i) => (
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
      tocMeta: t('toc.issues', { count: String(troubleshootItems.length) }),
      content: (
        <>
          {troubleshootItems.map((item, i) => (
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
          <P>{t('limits.intro')}</P>
          <List
            marker="chevron"
            items={[
              <Link
                key="limits"
                href="/docs/limits"
                className="text-[#FF6D1F] underline hover:no-underline"
              >
                {t('limits.linkLimits')}
              </Link>,
              <Link
                key="platforms"
                href="/docs/platforms"
                className="text-[#FF6D1F] underline hover:no-underline"
              >
                {t('limits.linkPlatforms')}
              </Link>,
            ]}
          />
          <P>{renderInlineCode(t('limits.tokens'))}</P>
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
      lastUpdatedLabel={locale === 'es' ? 'Actualizado' : 'Updated'}
      breadcrumb={[{ label: t('header.breadcrumbRoot'), href: '/docs' }, t('header.breadcrumbCurrent')]}
      metaChips={[
        { label: t('header.chips.versionLabel'), value: t('header.chips.versionValue') },
        { label: t('header.chips.toolsLabel'), value: toolCount },
        { label: t('header.chips.authLabel'), value: t('header.chips.authValue') },
        { label: t('header.chips.statusLabel'), value: t('header.chips.statusValue'), dot: true },
      ]}
      heroUrl={{
        value: SERVER_URL,
        copyLabel: t('header.copyLabel'),
        copiedLabel: t('header.copiedLabel'),
      }}
      heroCta={{ href: '#quick-start', label: t('header.quickStartCta') }}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sectionNav={docsSectionNav(locale, '/docs/mcp')}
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
        { href: '/automate', label: t('crossLinks.automate') },
        { href: '/socials', label: t('crossLinks.socials') },
        { href: '/docs/cli', label: t('crossLinks.cli') },
        { href: '/privacy', label: t('crossLinks.privacy') },
        { href: '/terms', label: t('crossLinks.terms') },
      ]}
    />
  )
}
