import React from 'react'
import type { Metadata } from 'next'
import Image from 'next/image'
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
import { MCP_CLIENTS, type McpClientMeta } from '@/lib/mcp-install'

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

// Per-client install block — logo + name header + accurate steps from the
// canonical mcp-install translation namespace + the correct install affordance
// (deeplink button, terminal command, JSON config, or URL). Pulled from the
// same MCP_CLIENTS data the marketing install panel uses, so the two surfaces
// can never drift.
function ClientInstallBlock({
  client,
  messages,
  prerequisiteLabel,
  learnMoreLabel,
  deeplinkNote,
}: {
  client: McpClientMeta
  messages: ReturnType<typeof getMessages>
  prerequisiteLabel: string
  learnMoreLabel: string
  deeplinkNote: string
}) {
  // stepKeys / descriptionKey / labelKey hold absolute paths (e.g.
  // `aiNative.mcpInstall.cursor.step1`). createTranslator's namespace param is
  // mandatory and would prepend itself, so resolve absolute paths manually.
  const resolve = (path: string): string => {
    const parts = path.split('.')
    let cur: unknown = messages
    for (const k of parts) {
      if (cur && typeof cur === 'object' && k in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[k]
      } else {
        return path // fallback to the key so missing translations are visible
      }
    }
    return typeof cur === 'string' ? cur : path
  }

  const steps = client.stepKeys.map(resolve)

  const renderInstall = () => {
    const install = client.install
    if (install.kind === 'deeplink') {
      return (
        <div className="flex flex-col gap-2">
          <a
            href={install.url}
            className="self-start inline-flex items-center gap-2 px-4 py-2.5 bg-[#FF6D1F] text-[#FDFCF9] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
          >
            {resolve(install.labelKey)}
          </a>
          <p className="font-sans text-[12px] text-[#777777]">{deeplinkNote}</p>
        </div>
      )
    }
    if (install.kind === 'deeplink-copy') {
      return (
        <div className="flex flex-col gap-2">
          <a
            href={install.deeplinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="self-start inline-flex items-center gap-2 px-4 py-2.5 bg-[#FF6D1F] text-[#FDFCF9] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
          >
            {resolve(install.labelKey)}
          </a>
          {install.fields.map((field) => (
            <div key={field.labelKey} className="flex flex-col gap-1 mt-1">
              <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
                {resolve(field.labelKey)}
              </span>
              <Pre>{field.value}</Pre>
            </div>
          ))}
        </div>
      )
    }
    if (install.kind === 'command') {
      return (
        <div className="flex flex-col gap-2">
          <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
            {resolve(install.descriptionKey)}
          </span>
          <Pre>{`$ ${install.command}`}</Pre>
        </div>
      )
    }
    if (install.kind === 'paste-config') {
      return (
        <div className="flex flex-col gap-2">
          <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
            {resolve(install.descriptionKey)}
            {install.settingsPath ? ` · ${install.settingsPath}` : ''}
          </span>
          <Pre>{install.config}</Pre>
        </div>
      )
    }
    // paste-url
    return (
      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777] uppercase">
          {resolve(install.descriptionKey)}
        </span>
        <Pre>{install.url}</Pre>
      </div>
    )
  }

  return (
    <div className="pt-2">
      <div id={`client-${client.id}`} className="flex items-center gap-3 pt-4 scroll-mt-[120px]">
        {/* `client.invert` flags logos whose source PNGs are white-on-transparent
            (ChatGPT, Windsurf). On the cream background those are invisible
            unflipped — `brightness-0` forces them to solid black, matching the
            install-panel's behavior on the same light background. */}
        <Image
          src={client.logo}
          alt={`${client.name} logo`}
          width={24}
          height={24}
          className={`w-6 h-6 object-contain ${client.invert ? 'brightness-0' : ''}`}
        />
        <h3 className="font-semibold text-[20px] text-[#1A1A1A] tracking-[-0.012em]">
          {client.name}
        </h3>
      </div>

      <ol className="flex flex-col gap-2.5 mt-4 ml-1">
        {steps.map((stepText, idx) => (
          <li key={idx} className="flex items-start gap-2.5">
            <span className="font-mono text-[12px] text-[#FF6D1F] font-semibold leading-[1.7] min-w-[18px]">
              {idx + 1}.
            </span>
            <span className="font-sans text-[15px] text-[#1A1A1A] leading-[1.7]">
              {stepText}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-4">{renderInstall()}</div>

      {client.prerequisite ? (
        <div className="mt-3 flex items-start gap-2 p-3 bg-[#FAF7F1] border-l-2 border-[#FF6D1F]">
          <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#FF6D1F] uppercase pt-0.5">
            {prerequisiteLabel}
          </span>
          <div className="font-sans text-[13px] text-[#555555] leading-[1.55] flex-1">
            <strong className="text-[#1A1A1A]">{resolve(client.prerequisite.labelKey)}</strong>
            {' — '}
            {resolve(client.prerequisite.detailKey)}
            {client.prerequisite.learnMoreUrl ? (
              <>
                {' '}
                <a
                  href={client.prerequisite.learnMoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#FF6D1F] underline hover:no-underline"
                >
                  {learnMoreLabel} ↗
                </a>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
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
                    href="/features/connect-your-ai"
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
      subItems: MCP_CLIENTS.map((c) => ({
        id: `client-${c.id}`,
        title: c.name,
      })),
      content: (
        <>
          <P>{t('quickStart.intro')}</P>

          {MCP_CLIENTS.map((client) => (
            <ClientInstallBlock
              key={client.id}
              client={client}
              messages={messages}
              prerequisiteLabel={t('quickStart.prerequisiteLabel')}
              learnMoreLabel={t('quickStart.learnMore')}
              deeplinkNote={t('quickStart.deeplinkNote')}
            />
          ))}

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
        { href: '/features/connect-your-ai', label: t('crossLinks.marketing') },
        { href: '/privacy', label: t('crossLinks.privacy') },
        { href: '/terms', label: t('crossLinks.terms') },
      ]}
    />
  )
}
