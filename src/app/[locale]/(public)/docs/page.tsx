import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Check } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsIcon } from '@/components/docs/docs-icons'
import { DocsHomeSearch } from '@/components/docs/docs-home-search'
import { MCP_TOOL_COUNT } from '@/lib/mcp-tool-count'
import { REPOSITORY_URL } from '@/lib/repository'

export const revalidate = 3600

/**
 * The `/docs` home: search first.
 *
 * A reader arrives here with a question, so the page opens on one search box
 * (the docs bar's palette, opened from here too) and four suggestions. Under
 * it: every way to drive Antwork as a tile, a short list of the guides people
 * come for beside the self-hosting panel, and an index of every topic.
 *
 * Links point at pages that exist. The sidebar (`docs-nav.ts`) is the full
 * navigation; this page is a set of ways in, so it does not repeat the API
 * endpoint list. `docs-index-coverage.test.ts` holds `docs-surfaces.ts`, the
 * catalogue, to every route under `/docs`.
 */

const EDIT_URL = `${REPOSITORY_URL}/blob/dev/src/app/%5Blocale%5D/(public)/docs/page.tsx`

/** The four suggested searches under the box, each straight to its answer. */
const SUGGESTIONS = [
  { key: 'connectClaude', href: '/docs/mcp#quick-start' },
  { key: 'scheduleApi', href: '/docs/api/create-post' },
  { key: 'selfHostFirebase', href: '/docs/self-hosting/firebase' },
  { key: 'webhooks', href: '/docs/api/webhooks' },
] as const

/** Tools & agents: eight tiles, the icon keyed into `DOCS_ICON`. */
const TOOLS = [
  { key: 'mcp', href: '/docs/mcp', icon: 'mcp' },
  { key: 'cli', href: '/docs/cli', icon: 'cli' },
  { key: 'api', href: '/docs/api', icon: 'api' },
  { key: 'noCode', href: '/docs/zapier', icon: 'zapier' },
  { key: 'claudeCode', href: '/automate/claude-code', icon: 'claudeCode' },
  { key: 'agents', href: '/docs/skills', icon: 'agents' },
  { key: 'autopilot', href: '/docs/autopilot', icon: 'autopilot' },
  { key: 'webhooks', href: '/docs/api/webhooks', icon: 'apiWebhooks' },
] as const

const GUIDES = [
  { key: 'connectClaude', href: '/docs/mcp#quick-start', meta: 'guide' },
  { key: 'autopilot', href: '/docs/autopilot', meta: 'guide' },
  { key: 'media', href: '/docs/mcp#media', meta: 'guide' },
  { key: 'scheduleApi', href: '/docs/api/create-post', meta: 'api' },
  { key: 'slack', href: '/docs/slack', meta: 'guide' },
  { key: 'platforms', href: '/docs/platforms', meta: 'reference' },
] as const

/**
 * The index. A row's label is a sidebar name (`nav`), a catalogue name
 * (`surface`), or a "see all" line (`more`, set in the accent).
 */
type IndexRow = { href: string } & ({ nav: string } | { surface: string } | { more: string })
const repoFile = (file: string) => `${REPOSITORY_URL}/blob/dev/${file}`

const INDEX: ReadonlyArray<{ key: string; rows: IndexRow[] }> = [
  {
    key: 'start',
    rows: [
      { nav: 'overview', href: '/docs' },
      { nav: 'quickstart', href: '/docs/quickstart' },
      { nav: 'connectAi', href: '/docs/mcp#quick-start' },
      { nav: 'connectAccounts', href: '/docs/troubleshooting/connect-account' },
      { nav: 'instagramConnect', href: '/docs/troubleshooting/instagram-connect' },
      { nav: 'facebookConnect', href: '/docs/troubleshooting/facebook-connect' },
      { nav: 'limits', href: '/docs/limits' },
      { nav: 'troubleshooting', href: '/docs/troubleshooting' },
    ],
  },
  {
    key: 'mcp',
    rows: [
      { surface: 'mcpTools', href: '/docs/mcp/tools' },
      { surface: 'mcpAuth', href: '/docs/mcp/auth' },
      { surface: 'autopilot', href: '/docs/autopilot' },
      { surface: 'mcpTroubleshooting', href: '/docs/mcp/troubleshooting' },
      { more: 'allTools', href: '/docs/mcp/tools' },
    ],
  },
  {
    key: 'rest',
    rows: [
      { surface: 'apiKeys', href: '/docs/api/keys' },
      { surface: 'apiCreate', href: '/docs/api/create-post' },
      { surface: 'apiMediaUpload', href: '/docs/api/upload-media' },
      { surface: 'apiAccounts', href: '/docs/api/list-accounts' },
      { surface: 'apiWebhooks', href: '/docs/api/webhooks' },
      { more: 'allEndpoints', href: '/docs/api' },
    ],
  },
  {
    key: 'tools',
    rows: [
      { nav: 'cli', href: '/docs/cli' },
      { nav: 'noCode', href: '/docs/zapier' },
      { surface: 'slack', href: '/docs/slack' },
      { nav: 'claudeCode', href: '/automate/claude-code' },
      { surface: 'skills', href: '/docs/skills' },
    ],
  },
  {
    key: 'selfHosting',
    rows: [
      { nav: 'selfHosting', href: '/docs/self-hosting' },
      { nav: 'shLocal', href: '/docs/self-hosting/run-locally' },
      { nav: 'shFirebase', href: '/docs/self-hosting/firebase' },
      { nav: 'shApps', href: '/docs/self-hosting/platform-apps' },
      { nav: 'shScheduling', href: '/docs/self-hosting/scheduled-publishing' },
      { nav: 'shConfig', href: '/docs/self-hosting/configuration' },
      { nav: 'shUpgrades', href: '/docs/self-hosting/upgrades' },
    ],
  },
  {
    key: 'project',
    rows: [
      { nav: 'contributing', href: repoFile('CONTRIBUTING.md') },
      { nav: 'security', href: repoFile('SECURITY.md') },
      { nav: 'licence', href: repoFile('TRADEMARKS.md') },
      { nav: 'changelog', href: '/changelog' },
    ],
  },
]

const EYEBROW = 'font-mono text-[11px] font-semibold tracking-[0.6px] uppercase text-[#8C857D]'
const SECTION_TITLE = 'font-ibm-plex text-[24px] md:text-[26px] font-semibold leading-tight text-ink'

/** A link that is a site route or, when it starts with a scheme, the repository. */
function AnyLink({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  if (href.startsWith('/')) {
    return (
      <Link href={href as never} className={className}>
        {children}
      </Link>
    )
  }
  return (
    <a href={href} target="_blank" rel="noopener" className={className}>
      {children}
    </a>
  )
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsIndex.meta')

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: '/docs',
    noIndex: isDev,
  })
}

export default async function DocsIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsHome')
  const nav = createTranslator(messages, 'docsNav')
  const surfaces = createTranslator(messages, 'docsIndex.surfaces')
  const count = String(MCP_TOOL_COUNT)

  const rowLabel = (row: IndexRow) =>
    'nav' in row
      ? nav(`items.${row.nav}`)
      : 'surface' in row
        ? surfaces(`${row.surface}.name`)
        : t(`index.${row.more}`, { count })

  return (
    <div className="max-w-[1048px] flex flex-col gap-12 md:gap-14 pt-8 md:pt-12 pb-16 md:pb-20">
      {/* Search first */}
      <section className="flex flex-col items-center gap-4 pt-2 md:pt-6 pb-2 text-center">
        <h1 className="font-ibm-plex text-[34px] md:text-[44px] font-semibold leading-[1.1] tracking-[-0.8px] text-ink text-balance">
          {t('hero.title')}
        </h1>
        <p className="max-w-[560px] font-sans text-[16px] md:text-[17px] leading-[26px] text-ink-soft text-pretty">
          {t('hero.subtitle')}
        </p>
        <DocsHomeSearch placeholder={t('hero.searchPlaceholder')} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="font-sans text-[13px] text-[#8C857D]">{t('hero.try')}</span>
          {SUGGESTIONS.map((s) => (
            <Link
              key={s.key}
              href={s.href as never}
              className="px-2.5 py-1 bg-band border border-rule rounded-full font-sans text-[12.5px] text-ink-soft hover:text-ink hover:border-[#D8D3C9] transition-colors"
            >
              {t(`suggestions.${s.key}`)}
            </Link>
          ))}
        </div>
      </section>

      {/* Tools & agents */}
      <section className="flex flex-col gap-4" aria-labelledby="docs-tools">
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <span className={EYEBROW}>{t('tools.eyebrow')}</span>
            <h2 id="docs-tools" className={SECTION_TITLE}>
              {t('tools.title')}
            </h2>
          </div>
          <Link
            href="/docs/mcp/tools"
            className="shrink-0 pb-1 font-sans text-[13.5px] font-semibold text-flame hover:text-ink transition-colors"
          >
            {t('tools.all')} →
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {TOOLS.map((tool) => {
            const Icon = docsIcon(tool.icon)
            return (
              <AnyLink
                key={tool.key}
                href={tool.href}
                className="group flex sm:flex-col items-start gap-3 sm:gap-2.5 p-4 sm:p-[18px] bg-paper border border-rule rounded-[10px] hover:border-ink-muted transition-colors"
              >
                <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-flame-tint rounded-[8px]">
                  <Icon aria-hidden="true" className="w-4 h-4 text-flame" strokeWidth={2} />
                </span>
                <span className="flex flex-col gap-1 sm:gap-2.5">
                  <span className="font-sans text-[15px] font-semibold text-ink group-hover:text-flame transition-colors">
                    {t(`tools.items.${tool.key}.title`)}
                  </span>
                  <span className="font-sans text-[13px] leading-[19px] text-ink-soft">
                    {t(`tools.items.${tool.key}.body`, { count })}
                  </span>
                </span>
              </AnyLink>
            )
          })}
        </div>
      </section>

      {/* Popular guides and self-hosting */}
      <section className="flex flex-col lg:flex-row gap-8 lg:gap-6">
        <div className="flex-1 min-w-0 flex flex-col gap-3">
          <h2 className={EYEBROW}>{t('guides.eyebrow')}</h2>
          <ul className="border-t border-rule">
            {GUIDES.map((g) => (
              <li key={g.key} className="border-b border-rule">
                <Link
                  href={g.href as never}
                  className="group flex items-center justify-between gap-4 px-0.5 py-[13px]"
                >
                  <span className="font-sans text-[14.5px] font-medium text-ink group-hover:text-flame transition-colors">
                    {t(`guides.items.${g.key}`)}
                  </span>
                  <span className="shrink-0 font-mono text-[11.5px] text-[#8C857D]">
                    {t(`guides.meta.${g.meta}`)}&nbsp;&nbsp;→
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:w-[480px] shrink-0 flex flex-col gap-3.5 p-6 md:p-[26px] bg-ink rounded-[12px]">
          <span className="font-mono text-[11px] font-semibold tracking-[0.6px] uppercase text-flame">
            {t('selfHost.eyebrow')}
          </span>
          <h2 className="font-ibm-plex text-[22px] font-semibold leading-tight text-paper">{t('selfHost.title')}</h2>
          <p className="font-sans text-[14px] leading-[22px] text-[#B8B2AA]">{t('selfHost.body')}</p>
          <pre className="px-3.5 py-3 bg-white/[0.06] rounded-[8px] overflow-x-auto font-mono text-[12px] leading-[20px] text-paper">
            <code>
              {'$ git clone https://github.com/polynode-co/antwork.git\n$ npm install && npm run dev:emu'}
            </code>
          </pre>
          <ul className="flex flex-col gap-[7px] font-sans text-[13.5px] leading-[16px]">
            <li className="flex items-center gap-2.5 text-[#7FC79A]">
              <Check aria-hidden="true" className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} />
              {t('selfHost.ready')}
            </li>
            {(t.raw('selfHost.bring') as string[]).map((line) => (
              <li key={line} className="flex items-center gap-2.5 text-[#B8B2AA]">
                <span aria-hidden="true" className="w-3.5 flex justify-center">
                  <span className="w-2 h-2 rounded-full bg-[#B8B2AA]" />
                </span>
                {line}
              </li>
            ))}
          </ul>
          <Link
            href="/docs/self-hosting"
            className="self-start mt-1 px-4 py-2.5 bg-flame rounded-[8px] font-sans text-[14px] font-semibold text-ink hover:bg-[#FF8A4C] transition-colors"
          >
            {t('selfHost.cta')}
          </Link>
        </div>
      </section>

      {/* All topics */}
      <section className="flex flex-col gap-5 pt-10 border-t border-rule" aria-labelledby="docs-index">
        <div className="flex flex-col gap-1.5">
          <span className={EYEBROW}>{t('index.eyebrow')}</span>
          <h2 id="docs-index" className={SECTION_TITLE}>
            {t('index.title')}
          </h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 min-[1400px]:grid-cols-6 gap-x-6 gap-y-8">
          {INDEX.map((col) => (
            <div key={col.key} className="flex flex-col gap-[9px]">
              <h3 className="pb-1 font-sans text-[14px] font-semibold text-ink">{t(`index.columns.${col.key}`)}</h3>
              {col.rows.map((row) => (
                <AnyLink
                  key={`${row.href}-${'more' in row ? 'more' : ''}`}
                  href={row.href}
                  className={
                    'more' in row
                      ? 'font-sans text-[13.5px] leading-[18px] text-flame hover:text-ink transition-colors'
                      : 'font-sans text-[13.5px] leading-[18px] text-ink-soft hover:text-ink transition-colors'
                  }
                >
                  {rowLabel(row)}
                  {'more' in row ? ' →' : ''}
                </AnyLink>
              ))}
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-5 border-t border-rule">
        <a
          href={EDIT_URL}
          target="_blank"
          rel="noopener"
          className="font-sans text-[13px] text-ink-soft hover:text-ink transition-colors"
        >
          {t('footer.edit')}
        </a>
        <span className="font-sans text-[13px] text-[#8C857D]">{t('footer.note')}</span>
      </div>

      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: siteConfig.url },
          { name: t('breadcrumb'), url: `${siteConfig.url}/docs` },
        ])}
      />
    </div>
  )
}
