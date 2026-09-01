import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { raisedCardClass } from '@/components/ui/raised-button'
import { DOCS_GROUPS, DOCS_SURFACES } from '@/lib/docs-surfaces'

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
    <>
      <section className="pt-10 md:pt-12 pb-9 md:pb-11 border-b border-rule flex flex-col gap-5">
        <span className="font-mono text-[11px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {t('eyebrow')}
        </span>
        <h1 className="font-ibm-plex text-[34px] md:text-[46px] font-bold leading-[1.05] tracking-[-0.01em] text-ink">
          {t('titleLead')} <span className="text-flame">{t('titleAccent')}</span>
        </h1>
        <p className="font-sans text-[16px] md:text-[17px] leading-[27px] text-ink-soft max-w-[640px]">
          {t('lede')}
        </p>
      </section>

      <div className="flex flex-col gap-12 md:gap-14 pt-10 md:pt-11 pb-16 md:pb-[72px]">
        {DOCS_GROUPS.map((group) => {
          const surfaces = DOCS_SURFACES.filter((s) => s.group === group)
          if (surfaces.length === 0) return null
          return (
            <section key={group} className="flex flex-col gap-5">
              {/* Same head motif as every page beneath this one: mono ordinal,
                  title, ink rule. */}
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 pb-1 border-b-[1.5px] border-ink">
                <span className="font-mono text-[12px] font-semibold text-flame">
                  {String(DOCS_GROUPS.indexOf(group) + 1).padStart(2, '0')}
                </span>
                <h2 className="flex-1 min-w-0 font-ibm-plex text-[22px] md:text-[27px] font-bold leading-tight text-ink">
                  {t(`groups.${group}`)}
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {surfaces.map((s) => {
                  const Icon = s.icon
                  return (
                    <Link
                      key={s.href}
                      href={s.href as never}
                      className={raisedCardClass('group bg-paper p-6 flex flex-col gap-3.5')}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon
                          aria-hidden
                          strokeWidth={1.75}
                          className="w-[18px] h-[18px] shrink-0 text-flame"
                        />
                        <h3 className="font-sans font-semibold text-[17px] tracking-[-0.01em]">
                          {t(`surfaces.${s.key}.name`)}
                        </h3>
                      </div>
                      <p className="font-sans text-[14px] leading-[23px] text-ink-soft">
                        {t(`surfaces.${s.key}.lede`)}
                      </p>
                      <span className="font-mono text-[10px] tracking-[0.08em] text-ink-muted">
                        {t(`surfaces.${s.key}.meta`)}
                      </span>
                      <span className="mt-auto pt-1 inline-flex items-center gap-2 font-sans text-[12.5px] font-semibold text-ink">
                        {t('readCta')}
                        <ArrowRight className="w-3.5 h-3.5 text-flame transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </Link>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>

      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: siteConfig.url },
          { name: t('eyebrow'), url: `${siteConfig.url}/docs` },
        ])}
      />
    </>
  )
}
