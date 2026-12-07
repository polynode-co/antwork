import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { DocsSidebarDrawer, DocsSidebarRail } from '@/components/docs/docs-sidebar'
import { DocsBar } from '@/components/docs/docs-bar'
import { docsNavTree, docsPageNames } from '@/lib/docs-surfaces'
import { docsNav } from '@/lib/docs-nav'
import { getMessages, createTranslator } from '@/lib/translations'
import { IntlScope } from '@/i18n/intl-scope'

/**
 * The docs section's chrome: the site header, the docs bar (search, tabs,
 * repository), the sidebar, and the article column that each page fills with
 * its content and "On this page" rail.
 *
 * The sidebar is a full-height column down the left edge rather than a rail
 * inside a centred column, so the section reads as a reference tool and not as
 * another marketing page. The footer stays: it is the site's link graph, and
 * docs pages are where search engines land.
 *
 * `--docs-header-h` is the site header's height once it has compacted on
 * scroll (desktop); the docs bar pins under it and the rail under both.
 */
export default async function DocsLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const sections = docsNavTree(locale)
  const pageNames = docsPageNames(locale)
  const messages = getMessages(locale)
  const lede = createTranslator(messages, 'docsIndex.surfaces')
  const t = createTranslator(messages, 'docsNav')
  const searchEntries = sections.flatMap((s) => s.pages.map((p) => ({ ...p, lede: lede(`${p.key}.lede`) })))
  const { main, api, tabs } = docsNav(locale)
  const nav = { main, api }

  return (
    <IntlScope scope="docs" locale={locale}>
      <div className="bg-paper text-ink min-h-screen" style={{ ['--docs-header-h' as string]: '62.5px' }}>
        <LandingHeader />
        <DocsBar searchEntries={searchEntries} tabs={tabs} navLabel={t('tabsLabel')} />
        <div className="lg:hidden">
          <DocsSidebarDrawer nav={nav} pageNames={pageNames} />
        </div>
        <div className="flex">
          {/* The rail's containing block: a full-height flex item, so the sticky
              child travels the whole article. */}
          <aside className="hidden lg:block w-[264px] shrink-0 border-r border-rule">
            <DocsSidebarRail nav={nav} pageNames={pageNames} />
          </aside>
          <div className="flex-1 min-w-0 px-5 md:px-10 xl:px-16">{children}</div>
        </div>
        <LandingFooter />
      </div>
    </IntlScope>
  )
}
