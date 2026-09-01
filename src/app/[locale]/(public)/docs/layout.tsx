import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { DocsSidebarDrawer, DocsSidebarRail } from '@/components/docs/docs-sidebar'
import { docsNavTree, docsPageNames } from '@/lib/docs-surfaces'

/**
 * The docs section's chrome.
 *
 * There was no layout here at all: every page rendered its own header, footer
 * and navigation rail, so the rail unmounted on each transition and `/docs` —
 * which deliberately does not use `DocsPageLayout` — had none of it. The
 * section's own home page was the one page that could not show you the section.
 *
 * Hoisting the sidebar here is what lets the index keep its card grid and still
 * sit inside the section, which is the argument its own docblock makes: a rail
 * listing the four cards a second time would be chrome pretending to be
 * navigation, but a rail that persists across every page is not that.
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

  const isEs = locale === 'es'
  const nav = {
    groups: docsNavTree(locale),
    pageNames: docsPageNames(locale),
    label: isEs ? 'Documentación' : 'Documentation',
    menuLabel: 'Docs',
  }

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />
      {/* Full-bleed under the header on small screens: the drawer is the only
          navigation there, so it should not sit inside the article's gutter. */}
      <div className="lg:hidden">
        <DocsSidebarDrawer {...nav} />
      </div>
      <div className="mx-auto w-full max-w-[1240px] px-5 md:px-8 flex gap-10 lg:gap-14">
        {/* The rail's containing block: a flex item, so it stretches to the
            row and the sticky child can travel the whole article. */}
        <div className="hidden lg:block w-[232px] shrink-0 pt-12">
          <DocsSidebarRail {...nav} />
        </div>
        <div className="flex-1 min-w-0">{children}</div>
      </div>
      <LandingFooter />
    </div>
  )
}
