import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, BookOpen, Terminal, Layers, Gauge } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedCardClass } from '@/components/ui/raised-button'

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
 * rail, numbered sections. An index of four cards has no sections to number,
 * and a rail listing them twice is chrome pretending to be navigation. The
 * cards use `raisedCardClass` and the surface tokens, so it is the same design
 * language as its children without wearing their layout.
 *
 * The surface list is the ONE hand-maintained thing here, which is why
 * `docs-index-coverage.test.ts` fails when a `/docs/*` route exists that no
 * card points at. That is the failure this page was created to fix, and it
 * would otherwise recur silently every time a page is added.
 */

/** Every docs surface, in reading order. */
const SURFACES = [
  { href: '/docs/mcp', key: 'mcp', icon: BookOpen },
  { href: '/docs/cli', key: 'cli', icon: Terminal },
  { href: '/docs/platforms', key: 'platforms', icon: Layers },
  { href: '/docs/limits', key: 'limits', icon: Gauge },
] as const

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
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <main>
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-14 md:pt-20">
          <div className="flex items-baseline gap-4 mb-7">
            <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-flame uppercase">
              {t('eyebrow')}
            </span>
            <span className="grow h-px bg-rule-soft" />
          </div>

          <div className="flex flex-col gap-6 max-w-[900px]">
            <h1 className="text-[42px] md:text-[62px] lg:text-[74px] font-extrabold tracking-[-0.035em] leading-[0.98]">
              {t('titleLead')} <span className="text-flame">{t('titleAccent')}</span>
            </h1>
            <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-ink-soft max-w-[52ch]">
              {t('lede')}
            </p>
          </div>
        </section>

        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-14 md:pt-16 pb-24 md:pb-28">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-[1000px]">
            {SURFACES.map((s) => {
              const Icon = s.icon
              return (
                <Link
                  key={s.href}
                  href={s.href as never}
                  className={raisedCardClass('group bg-paper p-7 flex flex-col gap-4')}
                >
                  <div className="flex items-center gap-3">
                    <Icon aria-hidden strokeWidth={1.75} className="w-5 h-5 shrink-0 text-flame" />
                    <h2 className="font-semibold text-[20px] tracking-[-0.02em]">
                      {t(`surfaces.${s.key}.name`)}
                    </h2>
                  </div>
                  <p className="font-sans text-[14.5px] leading-[1.65] text-ink-soft">
                    {t(`surfaces.${s.key}.lede`)}
                  </p>
                  <span className="font-mono text-[11px] tracking-[0.08em] text-ink-muted">
                    {t(`surfaces.${s.key}.meta`)}
                  </span>
                  <span className="mt-auto pt-2 inline-flex items-center gap-2 font-sans text-[13px] font-semibold text-ink">
                    {t('readCta')}
                    <ArrowRight className="w-4 h-4 text-flame transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              )
            })}
          </div>
        </section>
      </main>

      <LandingFooter />

      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: siteConfig.url },
          { name: t('eyebrow'), url: `${siteConfig.url}/docs` },
        ])}
      />
    </div>
  )
}
