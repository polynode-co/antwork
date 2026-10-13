import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { MethodBadge } from '@/components/docs/docs-primitives'
import { DOCS_SECTIONS } from '@/lib/docs-surfaces'

export const revalidate = 3600

/**
 * The `/docs` index.
 *
 * It exists because this path 404'd while `/docs/mcp` and `/docs/cli` both
 * lived beneath it — the same shape of gap this repo has hit three times before
 * (the eight `/docs/mcp/<client>` URLs that 404'd for the life of the welcome
 * emails, the 119 `/blog/tags/<tag>` archives, and `/automate/<client>/<platform>`
 * shipping outside the link graph entirely). A parent that 404s is worse than a
 * thin one: anything linking to `/docs` — a person guessing the URL, an agent
 * trimming a path, a future breadcrumb — lands on an error.
 *
 * Deliberately a directory, not a landing page, and NOT built on
 * `DocsPageLayout`. That frame is a spec sheet: hero, sticky table-of-contents
 * rail, numbered sections. An index has no sections of its own to number, and
 * an in-page rail listing the same cards again is chrome pretending to be
 * navigation — the sidebar in `docs/layout.tsx` is the navigation. The cards
 * use `raisedCardClass` and the surface tokens, so it is the same design
 * language as its children without wearing their layout.
 *
 * It DID wear a landing page for a while: a 74px split headline reading "Three
 * ways to drive Antwork" above five cards, only two of which are a way to drive
 * anything, and a fifth card orphaned in a two-column grid. The headline is
 * true now, the type is at the same scale as every other page in the section,
 * and the cards sit under three headings that say what each group is for.
 *
 * The surface list is the ONE hand-maintained thing here, which is why
 * `docs-index-coverage.test.ts` fails when a `/docs/*` route exists that no
 * card points at. That is the failure this page was created to fix, and it
 * would otherwise recur silently every time a page is added.
 */

/** Every docs surface, in reading order. */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsIndex.meta')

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
  const t = createTranslator(messages, 'docsIndex')

  return (
    <div className="max-w-[1040px] flex flex-col gap-[26px] pt-9 md:pt-11 pb-16 md:pb-[72px]">
      <h1 className="font-ibm-plex text-[32px] md:text-[40px] font-bold leading-[1.1] tracking-[-0.6px] text-ink text-balance">
        {t('titleLead')} <span className="text-flame">{t('titleAccent')}</span>
      </h1>
      <p className="max-w-[720px] font-sans text-[16px] md:text-[17px] leading-[28px] text-ink-soft">{t('lede')}</p>
      <Link
        href="/developers"
        className="self-start font-sans text-[14px] font-semibold text-flame hover:text-ink transition-colors"
      >
        {t('developersLink')} →
      </Link>

      {DOCS_SECTIONS.map((section) => {
        const pages = section.pages.filter((p) => p.href !== '/docs')
        if (pages.length === 0) return null
        return (
          <section key={section.key} className="flex flex-col gap-4 pt-4">
            <h2 className="font-ibm-plex text-[22px] md:text-[24px] font-bold leading-tight text-ink">
              {t(`sections.${section.key}`)}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pages.map((page) => {
                const Icon = page.icon
                return (
                  <Link
                    key={page.href}
                    href={page.href as never}
                    className="group flex flex-col gap-2 p-4 bg-white border-[1.5px] border-[#D8D3C9] rounded-[4px] hover:border-ink hover:shadow-[0_2px_0_#525252] transition-[border-color,box-shadow]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon aria-hidden className="w-4 h-4 shrink-0 text-flame" strokeWidth={1.75} />
                      <span className="flex-1 min-w-0 font-sans text-[15px] font-semibold text-ink">
                        {t(`surfaces.${page.key}.name`)}
                      </span>
                      {page.method && <MethodBadge method={page.method} />}
                    </span>
                    <span className="font-sans text-[13.5px] leading-[21px] text-ink-soft">
                      {t(`surfaces.${page.key}.lede`)}
                    </span>
                    <span className="font-mono text-[10.5px] text-ink-muted">{t(`surfaces.${page.key}.meta`)}</span>
                  </Link>
                )
              })}
            </div>
          </section>
        )
      })}

      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: siteConfig.url },
          { name: t('eyebrow'), url: `${siteConfig.url}/docs` },
        ])}
      />
    </div>
  )
}
