import React from 'react'
import { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, Info } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'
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
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Hero */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-14 md:pt-20">
        <div className="flex items-baseline gap-4 mb-7">
          <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase">
            {t.eyebrow}
          </span>
          <span className="grow h-px bg-[#EAE7E0]" />
          <span className="font-mono text-[12px] tracking-[0.1em] text-[#A8A29B] hidden sm:inline">
            {client}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-7 flex flex-col gap-6">
            {clientMark ? (
              <span className="inline-flex items-center justify-center w-[52px] h-[52px] bg-white border-[1.5px] border-[#1A1A1A]">
                <Image
                  src={clientMark.src}
                  alt=""
                  aria-hidden
                  width={26}
                  height={26}
                  className={`w-[26px] h-[26px] object-contain ${
                    clientMark.invert ? 'brightness-0' : ''
                  }`}
                />
              </span>
            ) : null}
            <h1 className="text-[42px] md:text-[62px] lg:text-[78px] font-extrabold tracking-[-0.035em] leading-[0.98]">
              {t.h1Lead}{' '}
              <span className="text-[#FF6D1F]">{c.name}</span>
            </h1>
            <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[38ch]">
              {clientAngle.lede}
            </p>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-5">
            <InstallBlock facts={c} labels={t} />

            {clientAngle.prerequisite ? (
              <div className="flex gap-3 items-start bg-[#FAF7F1] border-l-[3px] border-[#FF6D1F] px-4 py-3">
                <Info aria-hidden="true" className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2} />
                <p className="font-sans text-[13.5px] leading-[1.6] text-[#555555]">
                  {clientAngle.prerequisite}
                </p>
              </div>
            ) : null}

            <div className="flex gap-6">
              <HeroStat value={String(platformCount)} label={t.statPlatforms} />
              <span className="w-px bg-[#EAE7E0]" />
              <HeroStat value="0" label={t.statKeys} />
              <span className="w-px bg-[#EAE7E0]" />
              <HeroStat value={t.statFreeValue} label={t.statFree} />
            </div>
          </div>
        </div>
      </section>

      {/* Quick start — the same three steps the leaves carry, so the hub is a
          real starting point rather than a directory. */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24">
        <SectionHead title={t.quickStart} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-7">
          {clientAngle.steps.map((step, i) => (
            <div key={step.title} className={raisedCardClass('bg-[#FDFCF9] p-6 flex flex-col gap-3')}>
              <span className="font-mono text-[26px] font-bold text-[#FF6D1F] leading-none">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="font-sans text-[17px] font-semibold">{step.title}</span>
              <span className="font-sans text-[14.5px] leading-[1.65] text-[#555555]">
                {step.body}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Spoke grid. The single link every leaf gets, and the reason the footer
          points here instead of at a leaf. */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionHead title={t.platformsTitle(c.name)} />
          <span className="font-mono text-[11px] tracking-[0.14em] text-[#A8A29B] uppercase pb-1.5">
            {t.liveCount(platforms.length)}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mt-8">
          {platforms.map((p) => (
            <Link
              key={p.href}
              href={p.href as never}
              className={raisedCardClass(
                // A lone card in a three-column grid reads as a broken layout,
                // so while there is one it takes the width of two.
                // No min-height: grid items already stretch to the tallest in
                // the row, and a floor left the single card hollow.
                `group bg-[#FDFCF9] p-6 flex flex-col gap-3.5 ${
                  platforms.length === 1 ? 'md:col-span-2' : ''
                }`
              )}
            >
              <div className="flex items-center gap-3">
                {p.mark ? (
                  <Image
                    src={p.mark.src}
                    alt=""
                    aria-hidden
                    width={22}
                    height={22}
                    className={`w-[22px] h-[22px] shrink-0 object-contain ${
                      p.mark.invert ? 'brightness-0' : ''
                    }`}
                  />
                ) : null}
                <span className="text-[21px] font-bold tracking-[-0.015em] group-hover:text-[#FF6D1F] transition-colors">
                  {p.displayName}
                </span>
                <span className="ml-auto font-mono text-[10px] tracking-[0.16em] text-[#A8A29B]">
                  {p.limit}
                </span>
              </div>
              <p className="font-sans text-[14.5px] leading-[1.65] text-[#555555]">{p.lede}</p>
              <span className="mt-auto inline-flex items-center gap-2 font-sans text-[13.5px] font-semibold text-[#FF6D1F]">
                {t.readMore}
                <ArrowRight
                  aria-hidden="true"
                  className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform"
                  strokeWidth={2.5}
                />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Onward links */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24">
        <div className="flex items-center gap-4 mb-6">
          <span className="font-mono text-[11px] font-bold tracking-[0.24em] text-[#A8A29B] uppercase">
            {t.keepGoing}
          </span>
          <span className="grow h-px bg-[#EAE7E0]" />
        </div>
        <div className="flex flex-wrap gap-3.5">
          <OnwardLink href="/automate" label={t.linkIndex} />
          <OnwardLink href={`/docs/mcp/${client}`} label={t.linkClientDocs(c.name)} />
          <OnwardLink href="/socials" label={t.linkSocials} />
          <OnwardLink href="/skills" label={t.linkSkills} />
        </div>
      </section>

      {/* Closing CTA */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24 pb-20 md:pb-24">
        <div className="bg-[#1A1A1A] text-[#FDFCF9] px-8 md:px-14 py-12 md:py-14 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="flex flex-col gap-3 max-w-[640px]">
            <h2 className="text-[30px] md:text-[42px] font-bold tracking-[-0.03em] leading-[1.05]">
              {t.ctaTitle}
            </h2>
            <p className="font-sans text-[16px] leading-[1.6] text-[#FDFCF9]/70">{t.ctaBody}</p>
          </div>
          <Link
            href="/connect"
            className={raisedClass(
              'primary',
              'shrink-0 gap-2.5 px-7 py-4 font-sans text-[16px] font-semibold border-[#FDFCF9]'
            )}
          >
            {t.ctaButton}
            <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
          </Link>
        </div>
      </section>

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

/** Same three install shapes the leaf renders — see the note there. */
function InstallBlock({
  facts,
  labels,
}: {
  facts: ReturnType<typeof getClientFacts>
  labels: (typeof LABELS)['en'] | (typeof LABELS)['es']
}) {
  if (facts.installKind === 'deeplink') {
    return (
      <div className={raisedCardClass('bg-[#1A1A1A] p-6 flex flex-col gap-4')}>
        <span className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#FF6D1F] uppercase">
          {labels.oneClick}
        </span>
        <a
          href={facts.deeplinkUrl}
          className={raisedClass(
            'primary',
            'self-start gap-2.5 px-5 py-3 font-sans text-[14.5px] font-semibold'
          )}
        >
          {labels.installButton(facts.name)}
          <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
        </a>
        <span className="font-mono text-[11px] leading-[1.6] text-[#A8A29B]">
          {labels.deeplinkNote}
        </span>
      </div>
    )
  }

  return (
    <div className={raisedCardClass('bg-[#1A1A1A] p-6')}>
      <div className="flex items-center justify-between mb-4">
        <span className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#FF6D1F] uppercase">
          {facts.installKind === 'command' ? labels.oneCommand : labels.onePaste}
        </span>
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="w-[7px] h-[7px] rounded-full bg-[#525252]" />
          <span className="w-[7px] h-[7px] rounded-full bg-[#525252]" />
          <span className="w-[7px] h-[7px] rounded-full bg-[#FF6D1F]" />
        </span>
      </div>
      <pre className="font-mono text-[13px] leading-[1.75] text-[#FDFCF9] whitespace-pre-wrap break-all">
        <code>
          {facts.installKind === 'command' ? <span className="text-[#FF6D1F]">$ </span> : null}
          {facts.install}
        </code>
      </pre>
    </div>
  )
}

function SectionHead({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-3.5">
      <span className="w-7 h-0.5 bg-[#FF6D1F]" aria-hidden="true" />
      <h2 className="text-[28px] md:text-[38px] font-bold tracking-[-0.025em] leading-[1.1]">
        {title}
      </h2>
    </div>
  )
}

function HeroStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-mono text-[22px] font-bold leading-tight">{value}</span>
      <span className="font-mono text-[10px] tracking-[0.16em] text-[#A8A29B] uppercase">
        {label}
      </span>
    </div>
  )
}

function OnwardLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href as never}
      className={raisedClass('neutral', 'gap-2.5 px-5 py-3.5 font-sans text-[14.5px] font-medium')}
    >
      {label}
      <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
    </Link>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

// Same pattern as the leaf page: this cluster keeps its chrome strings local
// rather than in the message catalogues, because every one of them is built
// around a client or platform name that only this route knows.
const LABELS = {
  en: {
    eyebrow: 'Automate',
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
