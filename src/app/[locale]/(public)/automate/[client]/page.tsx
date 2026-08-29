import React from 'react'
import { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, Info } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import {
  AutomateHero,
  InstallBlock,
  ClosingCta,
  CommandSlab,
  ContextBar,
  GUTTER,
  Mark,
  OnwardLinks,
  Section,
} from '@/components/automate/automate-chrome'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import {
  CLIENT_ANGLE,
  PLATFORM_ANGLE,
  automationClients,
  automationPlatformsForClient,
  getClientFacts,
  getClientMark,
  getPlatformMark,
  hasAutomationClient,
  type AutomationLocale,
} from '@/lib/automation-pages'
import type { McpClientId } from '@/lib/mcp-install'

export const revalidate = 3600

// Every client is known at build time, so an unknown segment is a real 404.
export const dynamicParams = false

/**
 * `/automate/<client>` — the hub for one agent.
 *
 * Two jobs, and it would be worth building for either one alone:
 *
 * 1. The leaf pages already emit a `BreadcrumbList` whose middle crumb points
 *    here. Before this route existed that crumb advertised a URL that 404s —
 *    the same shape of mistake as the 119 `/blog/tags/<tag>` archives, which is
 *    why the sitemap config still carries a comment about them.
 * 2. It is the stable target for the one site-wide footer link into this
 *    cluster, so the footer does not need editing every time a pair lands.
 *    Discovery runs footer -> hub -> leaf, two hops from any page including the
 *    home page.
 *
 * Only emitted for clients that actually have pairs. A hub over an empty matrix
 * row would be a page whose entire content is a heading.
 */

const LOCALES: AutomationLocale[] = ['en', 'es']

export async function generateStaticParams() {
  return LOCALES.flatMap((locale) => automationClients().map((client) => ({ locale, client })))
}

type PageParams = { locale: string; client: string }

export async function generateMetadata({
  params,
}: {
  params: Promise<PageParams>
}): Promise<Metadata> {
  const { locale, client } = await params
  setRequestLocale(locale)
  if (!hasAutomationClient(client)) return {}

  const isEs = locale === 'es'
  const c = getClientFacts(client as McpClientId)
  const names = automationPlatformsForClient(client)
    .map((p) => p.displayName)
    .join(', ')

  const title = isEs
    ? `Automatiza tus redes con ${c.name} | Antwork`
    : `Automate your socials with ${c.name} | Antwork`
  const description = isEs
    ? `Redacta, programa y publica desde ${c.name}. Conexión OAuth en un clic, sin claves de API. Disponible para ${names}.`
    : `Draft, schedule and publish from ${c.name}. One-click OAuth, no API key. Available for ${names}.`

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title,
    description,
    type: 'docs',
    path: `/automate/${client}`,
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<PageParams> }) {
  const { locale, client } = await params
  setRequestLocale(locale)

  if (!hasAutomationClient(client)) {
    notFound()
  }

  const isEs = locale === 'es'
  const l: AutomationLocale = isEs ? 'es' : 'en'
  const localePath = isEs ? '/es' : ''

  const c = getClientFacts(client as McpClientId)
  const clientAngle = CLIENT_ANGLE[client][l]
  const t = LABELS[l]
  const clientMark = getClientMark(client)

  const title = isEs ? `Automatiza tus redes con ${c.name}` : `Automate your socials with ${c.name}`

  // Card copy is the platform's own hand-written lede, so the grid carries real
  // per-platform text rather than a repeated template line.
  const platforms = automationPlatformsForClient(client).map((p) => ({
    ...p,
    lede: PLATFORM_ANGLE[p.platform][l].lede,
    mark: getPlatformMark(p.platform),
    limit: PLATFORM_TEXT_LIMITS[p.platform].toLocaleString(isEs ? 'es-ES' : 'en-US'),
  }))

  // Counted from the rules file rather than typed, for the same reason every
  // other number on this cluster is.
  const platformCount = Object.keys(PLATFORM_TEXT_LIMITS).length

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <ContextBar
        crumbs={[
          { label: 'Antwork', href: '/' },
          { label: t.eyebrow, href: '/automate' },
          { label: c.name },
        ]}
        note={t.liveCount(platforms.length)}
      />

      <AutomateHero
        eyebrow={t.eyebrow}
        title={
          <>
            {t.h1Lead} <span className="text-flame">{c.name}</span>
          </>
        }
        lede={clientAngle.lede}
        mark={<Mark mark={clientMark} label={c.name} size="lg" />}
        chips={[
          { label: t.statPlatforms, value: String(platformCount) },
          { label: t.statKeys, value: '0' },
          { label: t.statFree, value: t.statFreeValue, accent: true },
        ]}
        cta={{
          href: '/connect',
          label: t.ctaButton,
          secondary: { href: '#connect', label: t.heroSecondary },
        }}
        aside={
          <div className="flex flex-col gap-4">
            <InstallBlock facts={c} labels={t} />
            {clientAngle.prerequisite ? (
              <div className="flex items-start gap-[11px] px-4 py-3.5 bg-flame-tint border-l-[3px] border-flame rounded-[4px]">
                <Info
                  aria-hidden="true"
                  className="w-[15px] h-[15px] shrink-0 mt-[3px] text-flame"
                  strokeWidth={2}
                />
                <p className="font-sans text-[13.5px] leading-[22px] text-ink-soft">
                  {clientAngle.prerequisite}
                </p>
              </div>
            ) : null}
          </div>
        }
      />

      {/* Quick start — the same three steps the leaves carry, so the hub is a
          real starting point rather than a directory. */}
      <Section id="connect" title={t.quickStart}>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {clientAngle.steps.map((step, i) => (
            <li
              key={step.title}
              className="flex flex-col gap-2 p-5 bg-band border border-rule rounded-[4px]"
            >
              <span className="font-mono text-[11px] font-semibold tracking-[0.11em] text-flame">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="font-sans text-[15px] font-semibold text-ink">{step.title}</span>
              <span className="font-sans text-[14px] leading-[23px] text-ink-soft">
                {step.body}
              </span>
            </li>
          ))}
        </ol>
      </Section>

      {/* Spoke grid. The single link every leaf gets, and the reason the footer
          points here instead of at a leaf. */}
      <Section title={t.platformsTitle(c.name)} meta={t.liveCount(platforms.length)}>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {platforms.map((p) => (
            <Link
              key={p.href}
              href={p.href as never}
              /* A lone card in a three-column grid reads as a broken layout,
                 so while there is one it takes the width of two. No
                 min-height: grid items already stretch to the tallest in the
                 row, and a floor left the single card hollow. */
              className={cn(
                'group flex flex-col gap-3 p-5 bg-paper border border-rule rounded-[4px] hover:border-ink transition-colors',
                platforms.length === 1 && 'md:col-span-2'
              )}
            >
              <span className="flex items-center gap-2.5">
                <Mark mark={p.mark} label={p.displayName} size="md" />
                <span className="font-sans text-[16px] font-semibold text-ink group-hover:text-flame transition-colors">
                  {p.displayName}
                </span>
                <span className="ml-auto font-mono text-[10px] tracking-[0.1em] text-[#8C857D] tabular-nums">
                  {p.limit}
                </span>
              </span>
              <p className="font-sans text-[14px] leading-[23px] text-ink-soft">{p.lede}</p>
              <span className="mt-auto inline-flex items-center gap-1.5 font-sans text-[12.5px] font-semibold text-flame">
                {t.readMore}
                <ArrowRight
                  aria-hidden="true"
                  className="w-3 h-3 group-hover:translate-x-0.5 transition-transform"
                  strokeWidth={2.5}
                />
              </span>
            </Link>
          ))}
        </div>
      </Section>

      <OnwardLinks
        label={t.keepGoing}
        links={[
          { href: '/automate', label: t.linkIndex },
          { href: `/docs/mcp/${client}`, label: t.linkClientDocs(c.name) },
          { href: '/socials', label: t.linkSocials },
          { href: '/skills', label: t.linkSkills },
        ]}
      />

      <ClosingCta title={t.ctaTitle} body={t.ctaBody} button={t.ctaButton} />

      <LandingFooter />

      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
          { name: t.eyebrow, url: `${siteConfig.url}${localePath}/automate` },
          { name: title, url: `${siteConfig.url}${localePath}/automate/${client}` },
        ])}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page-local pieces                                                           */
/* -------------------------------------------------------------------------- */





/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

// Same pattern as the leaf page: this cluster keeps its chrome strings local
// rather than in the message catalogues, because every one of them is built
// around a client or platform name that only this route knows.
const LABELS = {
  en: {
    eyebrow: 'Automate',
    heroSecondary: 'Connect it',
    h1Lead: 'Automate your socials with',
    oneCommand: 'One command',
    onePaste: 'One value to paste',
    oneClick: 'One click',
    installButton: (c: string) => `Add to ${c}`,
    deeplinkNote: 'the server name and URL travel inside the link',
    statPlatforms: 'Platforms',
    statKeys: 'API keys',
    statFree: 'To start',
    statFreeValue: 'free',
    quickStart: 'Connect it',
    platformsTitle: (c: string) => `Platforms you can drive from ${c}`,
    liveCount: (n: number) => `${n} live`,
    readMore: 'Read more',
    keepGoing: 'Keep going',
    linkIndex: 'All agents',
    linkClientDocs: (c: string) => `Full ${c} setup`,
    linkSocials: 'All platforms',
    linkSkills: 'Open-source agent skills',
    ctaTitle: 'Your agent already writes. Let it post.',
    ctaBody:
      'One command, one consent screen, and every connected account is something you can just ask for.',
    ctaButton: 'Connect your AI',
  },
  es: {
    eyebrow: 'Automatiza',
    heroSecondary: 'Cómo conectarlo',
    h1Lead: 'Automatiza tus redes con',
    oneCommand: 'Un comando',
    onePaste: 'Un valor que pegar',
    oneClick: 'Un clic',
    installButton: (c: string) => `Añadir a ${c}`,
    deeplinkNote: 'el nombre del servidor y la URL van dentro del enlace',
    statPlatforms: 'Plataformas',
    statKeys: 'Claves de API',
    statFree: 'Para empezar',
    statFreeValue: 'gratis',
    quickStart: 'Conéctalo',
    platformsTitle: (c: string) => `Plataformas que puedes manejar desde ${c}`,
    liveCount: (n: number) => `${n} disponibles`,
    readMore: 'Leer más',
    keepGoing: 'Sigue',
    linkIndex: 'Todos los agentes',
    linkClientDocs: (c: string) => `Configuración completa de ${c}`,
    linkSocials: 'Todas las plataformas',
    linkSkills: 'Skills de agente de código abierto',
    ctaTitle: 'Tu agente ya escribe. Deja que publique.',
    ctaBody:
      'Un comando, una pantalla de consentimiento, y cada cuenta conectada pasa a ser algo que simplemente pides.',
    ctaButton: 'Conecta tu IA',
  },
} as const
