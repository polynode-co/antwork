import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, breadcrumbStructuredData, collectionPageStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { ContextBar, GUTTER, Section } from '@/components/automate/automate-chrome'
import { SourceGroups, type SourceGroup } from '@/components/automate/source-groups'
import { type Platform } from '@/lib/platforms/common/text-validations'
import {
  automateSourcesByKind,
  getPlatformFacts,
  getPlatformMark,
  SOURCE_KIND_LABELS,
  type AutomationLocale,
} from '@/lib/automation-pages'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';
import { socialsPath } from '@/components/socials/socials-content';

export const revalidate = 3600

/**
 * `/integrations` — every place you post from, every place Antwork posts to,
 * and the developer surfaces, on one plain page.
 *
 * It exists to be linked: directory reviewers and the Zapier and n8n listings
 * want one URL that shows what Antwork connects to. So it carries no pitch of
 * its own, and every list is derived: sources from `automateSourcesByKind()`
 * (the `/automate` hubs), destinations from the platform rules file (one
 * `/socials/<platform>` hub each).
 */

const HREF = '/integrations'

/** The surfaces a developer builds on. Fixed: each is one docs page. */
const DEVELOPER_SURFACES: { href: string; name: Record<AutomationLocale, string> }[] = [
  { href: '/docs/api', name: { en: 'REST API', es: 'API REST' } },
  { href: '/docs/mcp', name: { en: 'MCP server', es: 'Servidor MCP' } },
  { href: '/docs/cli', name: { en: 'CLI', es: 'CLI' } },
  { href: '/docs/skills', name: { en: 'Agent skills', es: 'Skills de agente' } },
  { href: '/docs/zapier', name: { en: 'Zapier', es: 'Zapier' } },
  { href: '/docs/slack', name: { en: 'Slack', es: 'Slack' } },
]

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = LABELS[locale === 'es' ? 'es' : 'en']
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t.metaTitle,
    description: t.metaDescription,
    type: 'docs',
    path: HREF,
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const l: AutomationLocale = locale === 'es' ? 'es' : 'en'
  const localePath = l === 'es' ? '/es' : ''
  const t = LABELS[l]

  const sourceGroups: SourceGroup[] = automateSourcesByKind().map(({ kind, sources }) => ({
    key: kind,
    title: SOURCE_KIND_LABELS[kind][l].title,
    items: sources.map((s) => ({ name: s.name, href: s.href, mark: s.mark })),
  }))

  const platforms = (PUBLIC_PLATFORMS as Platform[]).map((slug) => ({
    name: getPlatformFacts(slug, l).displayName,
    href: socialsPath(slug),
    mark: getPlatformMark(slug),
  }))

  const developers = DEVELOPER_SURFACES.map((d) => ({ name: d.name[l], href: d.href, mark: null }))

  const sourceCount = sourceGroups.reduce((n, g) => n + g.items.length, 0)
  const all = [...sourceGroups.flatMap((g) => g.items), ...platforms, ...developers]

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <ContextBar crumbs={[{ label: 'Antwork', href: '/' }, { label: t.title }]} note={t.counts(sourceCount, platforms.length)} />

      <div className={`${GUTTER} flex flex-col gap-3.5 pt-10 md:pt-[54px] pb-2`}>
        <h1 className="font-ibm-plex text-[34px] md:text-[46px] font-bold leading-[1.05] tracking-[-0.01em] text-ink">
          {t.title}
        </h1>
        <p className="font-sans text-[16px] md:text-[17px] leading-[27px] text-ink-soft max-w-[62ch]">{t.lede}</p>
      </div>

      <Section id="from" title={t.fromTitle} meta={String(sourceCount)}>
        <SourceGroups groups={sourceGroups} />
      </Section>

      <Section id="to" title={t.toTitle} meta={String(platforms.length)}>
        <SourceGroups groups={[{ key: 'platforms', title: t.toGroup, items: platforms }]} />
      </Section>

      <Section id="developers" title={t.devTitle} meta={String(developers.length)} className="pb-20 md:pb-24">
        <SourceGroups groups={[{ key: 'developers', title: t.devGroup, items: developers }]} />
      </Section>

      <LandingFooter />

      <StructuredData
        data={[
          collectionPageStructuredData({
            name: t.title,
            description: t.metaDescription,
            url: `${siteConfig.url}${localePath}${HREF}`,
            items: all.map((i) => ({ name: i.name, url: `${siteConfig.url}${localePath}${i.href}` })),
            locale: l,
          }),
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.title, url: `${siteConfig.url}${localePath}${HREF}` },
          ]),
        ]}
      />
    </div>
  )
}

const LABELS = {
  en: {
    metaTitle: 'Integrations: where you post from and where Antwork posts to | Antwork',
    metaDescription:
      'Every app Antwork works with: the AI chat apps, coding agents, agents, automation tools and messaging apps you post from, the social networks Antwork posts to, and the developer surfaces.',
    title: 'Integrations',
    lede: 'Where you post from, where Antwork posts to, and what developers build on. Each link is that integration’s own page.',
    counts: (s: number, p: number) => `${s} sources · ${p} platforms`,
    fromTitle: 'Post from',
    toTitle: 'Post to',
    toGroup: 'Social networks',
    devTitle: 'Developers',
    devGroup: 'Developer surfaces',
  },
  es: {
    metaTitle: 'Integraciones: desde dónde publicas y dónde publica Antwork | Antwork',
    metaDescription:
      'Todas las apps con las que funciona Antwork: las apps de chat con IA, agentes de código, agentes, herramientas de automatización y apps de mensajería desde las que publicas, las redes sociales en las que publica Antwork y las superficies para desarrolladores.',
    title: 'Integraciones',
    lede: 'Desde dónde publicas, dónde publica Antwork y sobre qué construyen los desarrolladores. Cada enlace es la página propia de esa integración.',
    counts: (s: number, p: number) => `${s} orígenes · ${p} plataformas`,
    fromTitle: 'Publica desde',
    toTitle: 'Publica en',
    toGroup: 'Redes sociales',
    devTitle: 'Desarrolladores',
    devGroup: 'Superficies para desarrolladores',
  },
} as const
