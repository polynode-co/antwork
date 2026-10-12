import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { DocsSidebarDrawer, DocsSidebarRail } from '@/components/docs/docs-sidebar'
import { DocsTopBar } from '@/components/docs/docs-topbar'
import { docsNavTree, docsPageNames } from '@/lib/docs-surfaces'
import { getMessages, createTranslator } from '@/lib/translations'
import { IntlScope } from '@/i18n/intl-scope'

/**
 * The docs section's chrome: its own top bar, the sidebar, and the article
 * column that each page fills with its content and "On this page" rail.
 *
 * The sidebar is a full-height band down the left edge rather than a rail
 * inside a centred column, so the section reads as a reference tool and not as
 * another marketing page. The footer stays: it is the site's link graph, and
 * docs pages are where search engines land.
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
  const lede = createTranslator(getMessages(locale), 'docsIndex.surfaces')
  const searchEntries = sections.flatMap((s) => s.pages.map((p) => ({ ...p, lede: lede(`${p.key}.lede`) })))

  return (
    <IntlScope scope="docs" locale={locale}>
      <div className="bg-paper text-ink min-h-screen">
        <DocsTopBar searchEntries={searchEntries} />
        <div className="lg:hidden">
          <DocsSidebarDrawer sections={sections} pageNames={pageNames} />
        </div>
        <div className="flex">
          {/* The rail's containing block: a full-height flex item, so the sticky
              child travels the whole article. */}
          <aside className="hidden lg:block w-[304px] shrink-0 bg-band border-r border-[#D8D3C9]">
            <DocsSidebarRail sections={sections} pageNames={pageNames} />
          </aside>
          <div className="flex-1 min-w-0 px-5 md:px-10 xl:px-16">{children}</div>
        </div>
        <LandingFooter />
      </div>
    </IntlScope>
  )
}
