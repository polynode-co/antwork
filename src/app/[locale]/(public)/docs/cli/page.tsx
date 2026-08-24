import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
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

// Cache for an hour — docs change slowly. Same as /docs/mcp.
export const revalidate = 3600

interface CommandRow {
  name: string
  kind?: 'read' | 'write' | 'destructive'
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
  const t = createTranslator(messages, 'docsCli.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: '/docs/cli',
    noIndex: isDev,
  })
}

/**
 * Splits a translated string on backticks so `code`-marked fragments render as
 * <Code> while the prose around them stays translatable as one sentence.
 * Mirrors the helper in /docs/mcp rather than being shared, for the same reason
 * `DocsToc` duplicates the legal scroll-spy: neither page should drag the other
 * along when its copy changes.
 */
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

export default async function CliDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsCli')

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: t('overview.title'),
      content: (
        <>
          <P>{t('overview.intro')}</P>
          <Sub>{t('overview.statusTitle')}</Sub>
          <P>{renderInlineCode(t('overview.statusBody'))}</P>
          <Sub>{t('overview.notForTitle')}</Sub>
          <List
            items={(t.raw('overview.notForItems') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
          />
        </>
      ),
    },
    {
      id: 'install',
      title: t('install.title'),
      content: (
        <>
          <P>{renderInlineCode(t('install.intro'))}</P>
          <Sub>{t('install.notPublishedTitle')}</Sub>
          <Callout>{renderInlineCode(t('install.notPublishedBody'))}</Callout>
          <Sub>{t('install.fromSourceTitle')}</Sub>
          <Pre>
            {[
              'git clone https://github.com/polynode-co/antwork.git',
              'cd antwork.io && npm ci',
              'npm run cli:build',
              'cd packages/cli && npm link',
            ].join('\n')}
          </Pre>
          <P>{renderInlineCode(t('install.fromSourceBody'))}</P>
          <Sub>{t('install.npmTitle')}</Sub>
          <Pre>npm install -g antwork</Pre>
          <Sub>{t('install.verifyTitle')}</Sub>
          <Pre>{'antwork --version'}</Pre>
          <P>{renderInlineCode(t('install.verifyNote'))}</P>
        </>
      ),
    },
    {
      id: 'quick-start',
      title: t('quickStart.title'),
      content: (
        <>
          <Sub>{t('quickStart.step1Title')}</Sub>
          <Pre>antwork login</Pre>
          <P>{t('quickStart.step1Body')}</P>
          <Sub>{t('quickStart.step2Title')}</Sub>
          <Pre>antwork whoami</Pre>
          <P>{t('quickStart.step2Body')}</P>
          <Sub>{t('quickStart.step3Title')}</Sub>
          <Pre>antwork tools</Pre>
          <P>{t('quickStart.step3Body')}</P>
        </>
      ),
    },
    {
      id: 'commands',
      title: t('commands.title'),
      content: (
        <>
          <P>{renderInlineCode(t('commands.intro'))}</P>
          <ToolTable rows={t.raw('commands.rows') as CommandRow[]} />
          <Sub>{t('commands.outputTitle')}</Sub>
          <P>{renderInlineCode(t('commands.outputBody'))}</P>
          <List
            items={(t.raw('commands.exitRows') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
          />
        </>
      ),
    },
    {
      id: 'tools',
      title: t('toolsSection.title'),
      content: (
        <>
          <P>{renderInlineCode(t('toolsSection.intro'))}</P>
          <Pre>
            {[
              'antwork tool list_posts status=draft limit=20',
              'antwork tool get_post_context platform=linkedin',
              'antwork tool attach_media post_id=abc123 media_urls=@media.json',
            ].join('\n')}
          </Pre>
          <Sub>{t('toolsSection.typingTitle')}</Sub>
          <P>{t('toolsSection.typingBody')}</P>
          <List
            items={(t.raw('toolsSection.typingRows') as string[]).map((item, i) => (
              <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
            ))}
          />
          <P>{renderInlineCode(t('toolsSection.escapeNote'))}</P>
          <Callout>{renderInlineCode(t('toolsSection.schemaNote'))}</Callout>
        </>
      ),
    },
    {
      id: 'authentication',
      title: t('auth.title'),
      content: (
        <>
          <P>{renderInlineCode(t('auth.intro'))}</P>
          <Sub>{t('auth.storageTitle')}</Sub>
          <P>{renderInlineCode(t('auth.storageBody'))}</P>
          <Sub>{t('auth.securityTitle')}</Sub>
          <Callout>{renderInlineCode(t('auth.securityBody'))}</Callout>
          <Sub>{t('auth.lifetimeTitle')}</Sub>
          <P>{t('auth.lifetimeBody')}</P>
        </>
      ),
    },
    {
      id: 'ssh',
      title: t('remote.title'),
      content: (
        <>
          <P>{t('remote.intro')}</P>
          <Pre>
            {['ssh -L 51337:127.0.0.1:51337 your-host', 'ANTWORK_CALLBACK_PORT=51337 antwork login'].join(
              '\n',
            )}
          </Pre>
          <P>{t('remote.note')}</P>
        </>
      ),
    },
    {
      id: 'automation',
      title: t('automation.title'),
      content: (
        <>
          <P>{t('automation.intro')}</P>
          <P>{t('automation.body')}</P>
          <Sub>{t('automation.warningTitle')}</Sub>
          <Callout>{renderInlineCode(t('automation.warningBody'))}</Callout>
        </>
      ),
    },
    {
      id: 'environment',
      title: t('environment.title'),
      content: <ToolTable rows={t.raw('environment.rows') as CommandRow[]} />,
    },
    {
      id: 'troubleshooting',
      title: t('troubleshooting.title'),
      content: (
        <>
          {(t.raw('troubleshooting.items') as TroubleshootItem[]).map((item) => (
            <React.Fragment key={item.title}>
              <Sub>{item.title}</Sub>
              <P>{renderInlineCode(item.body)}</P>
            </React.Fragment>
          ))}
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
        { href: '/automate', label: t('crossLinks.automate') },
        { href: '/socials', label: t('crossLinks.socials') },
        { href: '/docs/mcp', label: t('crossLinks.mcp') },
        { href: '/connect', label: t('crossLinks.connect') },
        { href: '/terms', label: t('crossLinks.terms') },
      ]}
    />
  )
}
