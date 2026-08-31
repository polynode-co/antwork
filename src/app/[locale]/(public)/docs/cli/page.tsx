import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsSectionNav } from '@/lib/docs-surfaces'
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
import { CLI_VERSION } from '@/lib/cli-version'

// The one string a reader comes to this page to copy.
const INSTALL_COMMAND = 'npm install -g antwork'

// Hoisted so each block's copy button and its rendered text are the same
// string — a copy control that hands over something other than what is on
// screen is worse than none.
const FROM_SOURCE = [
  'git clone https://github.com/polynode-co/antwork.git',
  'cd antwork.io && npm ci',
  'npm run cli:build',
  'cd packages/cli && npm link',
]

const TOOL_EXAMPLES = [
  'antwork tool list_posts status=draft limit=20',
  'antwork tool get_post_context platform=linkedin',
  'antwork tool attach_media post_id=abc123 media_urls=@media.json',
]

const SSH_FORWARD = [
  'ssh -L 51337:127.0.0.1:51337 your-host',
  'ANTWORK_CALLBACK_PORT=51337 antwork login',
]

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

  // Same rule as /docs/mcp: every count on the page reads the rows, so adding
  // a command changes the chip, the head note and the rail entry at once.
  const commandRows = t.raw('commands.rows') as CommandRow[]
  const envRows = t.raw('environment.rows') as CommandRow[]
  const troubleshootItems = t.raw('troubleshooting.items') as TroubleshootItem[]
  const commandCount = String(commandRows.length)

  const copy = { copyLabel: t('header.copyLabel'), copiedLabel: t('header.copiedLabel') }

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
          <Pre label={t('codeLabels.install')} copyValue={INSTALL_COMMAND} {...copy}>
            {INSTALL_COMMAND}
          </Pre>
          <Sub>{t('install.verifyTitle')}</Sub>
          <Pre label={t('codeLabels.verify')} copyValue="antwork --version" {...copy}>
            antwork --version
          </Pre>
          <P>{renderInlineCode(t('install.verifyNote'))}</P>
          <Sub>{t('install.fromSourceTitle')}</Sub>
          <P>{renderInlineCode(t('install.fromSourceBody'))}</P>
          <Pre
            label={t('codeLabels.fromSource')}
            copyValue={FROM_SOURCE.join('\n')}
            {...copy}
          >
            {FROM_SOURCE.join('\n')}
          </Pre>
        </>
      ),
    },
    {
      id: 'quick-start',
      title: t('quickStart.title'),
      content: (
        <>
          <Sub>{t('quickStart.step1Title')}</Sub>
          <Pre label={t('codeLabels.login')} copyValue="antwork login" {...copy}>
            antwork login
          </Pre>
          <P>{t('quickStart.step1Body')}</P>
          <Sub>{t('quickStart.step2Title')}</Sub>
          <Pre label={t('codeLabels.whoami')} copyValue="antwork whoami" {...copy}>
            antwork whoami
          </Pre>
          <P>{t('quickStart.step2Body')}</P>
          <Sub>{t('quickStart.step3Title')}</Sub>
          <Pre label={t('codeLabels.toolsList')} copyValue="antwork tools" {...copy}>
            antwork tools
          </Pre>
          <P>{t('quickStart.step3Body')}</P>
        </>
      ),
    },
    {
      id: 'commands',
      title: t('commands.title'),
      headMeta: t('commands.headMeta', { count: commandCount }),
      tocMeta: t('toc.commands', { count: commandCount }),
      content: (
        <>
          <P>{renderInlineCode(t('commands.intro'))}</P>
          <ToolTable
            rows={commandRows}
            headers={{
              name: t('commands.tableHeaders.name'),
              kind: t('commands.tableHeaders.kind'),
              desc: t('commands.tableHeaders.desc'),
            }}
          />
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
          <Pre
            label={t('codeLabels.toolCalls')}
            copyValue={TOOL_EXAMPLES.join('\n')}
            {...copy}
          >
            {TOOL_EXAMPLES.join('\n')}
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
          <Pre label={t('codeLabels.ssh')} copyValue={SSH_FORWARD.join('\n')} {...copy}>
            {SSH_FORWARD.join('\n')}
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
      tocMeta: t('toc.vars', { count: String(envRows.length) }),
      content: (
        <ToolTable
          rows={envRows}
          headers={{
            name: t('environment.tableHeaders.name'),
            desc: t('environment.tableHeaders.desc'),
          }}
        />
      ),
    },
    {
      id: 'troubleshooting',
      title: t('troubleshooting.title'),
      tocMeta: t('toc.issues', { count: String(troubleshootItems.length) }),
      content: (
        <>
          {troubleshootItems.map((item) => (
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
      lastUpdatedLabel={locale === 'es' ? 'Actualizado' : 'Updated'}
      breadcrumb={[{ label: t('header.breadcrumbRoot'), href: '/docs' }, t('header.breadcrumbCurrent')]}
      metaChips={[
        { label: t('header.chips.versionLabel'), value: `v${CLI_VERSION}` },
        { label: t('header.chips.commandsLabel'), value: commandCount },
        { label: t('header.chips.nodeLabel'), value: t('header.chips.nodeValue') },
        { label: t('header.chips.statusLabel'), value: t('header.chips.statusValue'), dot: true },
      ]}
      heroUrl={{ value: INSTALL_COMMAND, ...copy }}
      heroCta={{ href: '#quick-start', label: t('header.quickStartCta') }}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sectionNav={docsSectionNav(locale, '/docs/cli')}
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
        { href: '/docs/mcp', label: t('crossLinks.mcp') },
        { href: '/terms', label: t('crossLinks.terms') },
      ]}
    />
  )
}
