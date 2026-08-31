import React from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { MCP_TOOL_COUNT } from '@/lib/mcp-tool-count'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { Link } from '@/i18n/routing'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  Callout,
  Pre,
} from '@/components/docs/docs-page-layout'
import { ClientInstallBlock } from '@/components/docs/client-install-block'
import { McpClientGrid } from '@/components/docs/mcp-client-grid'
import { MCP_CLIENTS, ANTWORK_MCP_URL, ANTWORK_MCP_NAME } from '@/lib/mcp-install'
import { automationPlatformsForClient } from '@/lib/automation-pages'
import { locales } from '@/i18n/config'

// Cache for an hour, matching the parent reference page — docs change slowly.
export const revalidate = 3600

// Every client id is known at build time, so an unknown segment is a real 404
// rather than something to render on demand.
export const dynamicParams = false

export async function generateStaticParams() {
  return locales.flatMap((locale) =>
    MCP_CLIENTS.map((client) => ({ locale, client: client.id })),
  )
}

function findClient(id: string) {
  return MCP_CLIENTS.find((c) => c.id === id)
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; client: string }>
}): Promise<Metadata> {
  const { locale, client: clientId } = await params
  setRequestLocale(locale)

  const client = findClient(clientId)
  if (!client) {
    return { title: 'Not Found', robots: { index: false, follow: false } }
  }

  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcpClient')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title: t('meta.title', { client: client.name }),
    description: t('meta.description', { client: client.name }),
    type: 'docs',
    path: `/docs/mcp/${client.id}`,
    noIndex: isDev,
  })
}

export default async function McpClientDocsPage({
  params,
}: {
  params: Promise<{ locale: string; client: string }>
}) {
  const { locale, client: clientId } = await params
  setRequestLocale(locale)

  const client = findClient(clientId)
  if (!client) {
    notFound()
  }

  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcpClient')

  // `usage.prompts` is an array in the message catalogue so each locale can carry
  // a different number of examples without a schema change.
  const prompts = (t.raw('usage.prompts') as string[] | undefined) ?? []

  const localePath = locale === 'en' ? '' : `/${locale}`
  const pageUrl = `${siteConfig.url}${localePath}/docs/mcp/${client.id}`

  const breadcrumb = breadcrumbStructuredData([
    { name: 'Docs', url: `${siteConfig.url}${localePath}/docs/mcp` },
    { name: t('header.title', { client: client.name }), url: pageUrl },
  ])

  const automationPlatforms = automationPlatformsForClient(client.id)

  const sections: DocsSection[] = [
    {
      id: 'install',
      title: t('install.title', { client: client.name }),
      content: (
        <>
          <P>{t('install.intro', { client: client.name })}</P>

          <ClientInstallBlock
            client={client}
            messages={messages}
            prerequisiteLabel={t('install.prerequisiteLabel')}
            learnMoreLabel={t('install.learnMore')}
            deeplinkNote={t('install.deeplinkNote')}
          />

          <Callout>
            <strong>{t('install.signupFirstStrong')}</strong>{' '}
            {t('install.signupFirst')}{' '}
            <Link href="/connect" className="text-[#FF6D1F] underline hover:no-underline">
              antwork.io/connect
            </Link>
            .
          </Callout>
        </>
      ),
    },
    {
      id: 'server',
      title: t('server.title'),
      content: (
        <>
          <Sub>{t('server.urlLabel')}</Sub>
          <Pre>{ANTWORK_MCP_URL}</Pre>
          <Sub>{t('server.nameLabel')}</Sub>
          <Pre>{ANTWORK_MCP_NAME}</Pre>
          <P>{t('server.detail', { client: client.name })}</P>
        </>
      ),
    },
    {
      id: 'usage',
      title: t('usage.title', { client: client.name }),
      content: (
        <>
          <P>{t('usage.intro', { client: client.name, count: String(MCP_TOOL_COUNT) })}</P>
          <List items={prompts} />
          <P>{t('usage.outro')}</P>
        </>
      ),
    },
    {
      id: 'troubleshooting',
      title: t('troubleshooting.title'),
      content: (
        <>
          <P>{t('troubleshooting.intro', { client: client.name })}</P>
          <List
            items={[
              t('troubleshooting.notListed', { client: client.name }),
              t('troubleshooting.authLoop'),
              t('troubleshooting.noAccounts'),
            ]}
          />
          <P>
            {t('troubleshooting.seeReference')}{' '}
            <Link
              href="/docs/mcp"
              className="text-[#FF6D1F] underline hover:no-underline"
            >
              {t('crossLinks.reference')}
            </Link>
            .
          </P>
        </>
      ),
    },
    // Reciprocal edge into /automate/<client>/<platform>. Those pages have
    // linked here since they shipped; nothing linked back, so the pair was a
    // one-way street and the automate cluster had no inbound link at all.
    // Rendered only for clients that have pairs.
    ...(automationPlatforms.length > 0
      ? [
          {
            id: 'automate',
            title: t('automate.title'),
            content: (
              <>
                <P>{t('automate.intro', { client: client.name })}</P>
                <List
                  items={automationPlatforms.map((p) => (
                    <Link
                      key={p.href}
                      href={p.href as never}
                      className="text-[#FF6D1F] underline hover:no-underline"
                    >
                      {t('automate.linkLabel', {
                        platform: p.displayName,
                        client: client.name,
                      })}
                    </Link>
                  ))}
                />
              </>
            ),
          },
        ]
      : []),
    {
      id: 'other-clients',
      title: t('otherClients.title'),
      content: (
        <>
          <P>{t('otherClients.intro')}</P>
          <McpClientGrid exclude={client.id} />
        </>
      ),
    },
  ]

  return (
    <>
      <StructuredData data={breadcrumb} />
      <DocsPageLayout
        eyebrow={t('header.eyebrow')}
        title={t('header.title', { client: client.name })}
        subtitle={t('header.subtitle', { client: client.name })}
        lastUpdated={t('header.lastUpdated')}
        lastUpdatedLabel={locale === 'es' ? 'Actualizado' : 'Updated'}
      breadcrumb={[t('header.breadcrumbRoot'), t('header.breadcrumbParent'), client.name]}
        tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
        sections={sections}
        contactEmail="iker.gonzalez@antwork.io"
        contactFormLabel={t('contact.formCta')}
        contactTitle={t('contact.title')}
        contactSubtitle={t('contact.subtitle')}
        contactLocation={t('contact.location')}
        contactSectionLabel={t('contact.title')}
        crossLinks={[
          { href: '/docs/mcp', label: t('crossLinks.reference') },
          // The install steps above describe adding the skill; nothing linked
          // to it, so /skills took 73 inbound links from the automate cluster
          // and none from the docs that tell you to install it.
          { href: '/skills', label: t('crossLinks.skills') },
          { href: '/privacy', label: t('crossLinks.privacy') },
        ]}
      />
    </>
  )
}
