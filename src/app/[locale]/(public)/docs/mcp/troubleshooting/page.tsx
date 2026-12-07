import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Pre,
  Sub,
  renderInlineCode,
} from '@/components/docs/docs-page-layout'
import {
  fillTroubleshootCopy,
  troubleshootCommands,
  type TroubleshootSection,
} from '@/lib/mcp-troubleshooting'
import { CHATGPT_APP_URL } from '@/lib/mcp-install'

/**
 * The failures, on a URL someone can be sent.
 *
 * Grouped by where the reader is stuck (connecting their AI, signing in,
 * connecting an account, publishing), with the developer-facing failures last.
 * Every failure is its own heading, TOC row and anchor, which is the whole
 * reason to send somebody a troubleshooting link rather than a page.
 *
 * Anchors are the item's `id`, written in the messages and shared by both
 * locales, so a link from the app or an email lands on the same entry in either
 * language. The developer ids are the slugs the English titles produced before
 * the ids existed, so links already sent keep working.
 *
 * Values that live in code are filled in here rather than typed into the copy:
 * the server URL, the free allowance, the switch-account window, the consent
 * lifetime and the install commands (`src/lib/mcp-troubleshooting.ts`).
 */

export const revalidate = 3600

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsMcp.pages.troubleshooting')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('metaTitle'),
    description: t('metaDescription'),
    type: 'docs',
    path: '/docs/mcp/troubleshooting',
    noIndex: isDev,
  })
}

export default async function McpTroubleshootingPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp')
  const p = createTranslator(messages, 'docsMcp.pages.troubleshooting')
  const prompt = createTranslator(messages, 'oauthConsent')('firstPromptExample')

  const groups = t.raw('troubleshooting.sections') as TroubleshootSection[]
  const commandLabel = t('troubleshooting.commandLabel')
  const copyLabel = t('troubleshooting.copy')
  const copiedLabel = t('troubleshooting.copied')
  const chatgptListing = t('troubleshooting.chatgptListing')

  const sections: DocsSection[] = groups.map((group) => ({
    id: group.id,
    title: group.title,
    tocMeta: String(group.items.length),
    subItems: group.items.map((item) => ({ id: item.id, title: item.title })),
    content: (
      <div className="flex flex-col gap-8">
        {group.items.map((item) => (
          <div key={item.id} id={item.id} className="flex flex-col gap-3 scroll-mt-24 lg:scroll-mt-[140px]">
            <Sub>{item.title}</Sub>
            <P>{renderInlineCode(fillTroubleshootCopy(item.body, prompt))}</P>
            {/* Every ChatGPT answer here says "find it in the directory"; the
                listing itself is one click, and a link crawlers can follow. */}
            {item.id.startsWith('chatgpt-') ? (
              <P>
                <a href={CHATGPT_APP_URL} target="_blank" rel="noopener noreferrer" className="text-[#FF6D1F] underline hover:no-underline">
                  {chatgptListing}
                </a>
              </P>
            ) : null}
            {troubleshootCommands(item.command).map((line) => (
              <Pre
                key={line}
                label={commandLabel}
                copyValue={line}
                copyLabel={copyLabel}
                copiedLabel={copiedLabel}
              >
                {line}
              </Pre>
            ))}
          </div>
        ))}
      </div>
    ),
  }))

  return (
    <DocsPageLayout
      href="/docs/mcp/troubleshooting"
      locale={locale}
      title={p('title')}
      subtitle={p('subtitle')}
      // A reader can land here mid-way through connecting ChatGPT, straight from
      // Connections. Its setup guide, with the walkthrough video, is the likely
      // fix, so it is the first thing on the page.
      heroCta={{ href: locale === 'es' ? '/es/automate/chatgpt' : '/automate/chatgpt', label: p('chatgptCta') }}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sections={sections}
      showContact
      contactEmail="iker.gonzalez@antwork.io"
      contactFormLabel={t('contact.formCta')}
      contactTitle={t('contact.title')}
      contactSubtitle={t('contact.subtitle')}
      contactLocation={t('contact.location')}
      contactSectionLabel={t('contact.title')}
    />
  )
}
