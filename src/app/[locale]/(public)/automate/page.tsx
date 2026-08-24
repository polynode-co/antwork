import React from 'react'
import { Metadata } from 'next'
import Image from 'next/image'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import {
  CLIENT_ANGLE,
  automationClients,
  automationPlatformsForClient,
  getClientFacts,
  type AutomationLocale,
} from '@/lib/automation-pages'
import { MCP_CLIENTS } from '@/lib/mcp-install'

export const revalidate = 3600

/**
 * `/automate` — the top of the cluster.
 *
 * Framed by the job rather than the entity, deliberately. `/docs/mcp` is
 * already a directory of these same eight clients; a second page whose job is
 * "list the AI clients" would compete with it for the same query. This one
 * answers "what can I do once it is connected" and hands off to a hub per
 * client, while `/docs/mcp` answers "how do I connect it".
 *
 * It exists mainly so the site-wide footer link has one stable target: with one
 * client the footer pointed at that client's hub, which stops working the
 * moment there are eight.
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const isEs = locale === 'es'

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title: isEs
      ? 'Automatiza tus redes desde la IA que ya usas | Antwork'
      : 'Automate your socials from the AI you already use | Antwork',
    description: isEs
      ? 'Conecta Antwork a Claude, ChatGPT, Cursor, VS Code, Windsurf, OpenClaw, Claude Code o Gemini CLI y publica en ocho plataformas sin salir del chat.'
      : 'Connect Antwork to Claude, ChatGPT, Cursor, VS Code, Windsurf, OpenClaw, Claude Code or Gemini CLI and post to eight platforms without leaving the chat.',
    type: 'docs',
    path: '/automate',
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)

  const isEs = locale === 'es'
  const l: AutomationLocale = isEs ? 'es' : 'en'
  const localePath = isEs ? '/es' : ''
  const t = LABELS[l]

  const platformCount = Object.keys(PLATFORM_TEXT_LIMITS).length

  const clients = automationClients().map((id) => {
    const facts = getClientFacts(id)
    const meta = MCP_CLIENTS.find((c) => c.id === id)
    return {
      id,
      name: facts.name,
      logo: meta?.logo,
      // `invert` flags marks that are white-on-transparent (ChatGPT, Windsurf)
      // and would be invisible on cream. Everything else keeps its own colour —
      // flattening all eight turned the filled Claude mark into a black square.
      invert: meta?.invert ?? false,
      installKind: facts.installKind,
      platforms: automationPlatformsForClient(id).length,
      rendersPanels: CLIENT_ANGLE[id][l].rendersPanels,
      href: `/automate/${id}`,
    }
  })

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <section className="px-6 md:px-12 lg:px-[72px] pt-14 md:pt-20">
        <div className="flex items-baseline gap-4 mb-7">
          <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase">
            {t.eyebrow}
          </span>
          <span className="grow h-px bg-[#EAE7E0]" />
          <span className="font-mono text-[12px] tracking-[0.1em] text-[#A8A29B] hidden sm:inline">
            {t.counts(clients.length, platformCount)}
          </span>
        </div>

        <div className="flex flex-col gap-6 max-w-[900px]">
          <h1 className="text-[42px] md:text-[62px] lg:text-[74px] font-extrabold tracking-[-0.035em] leading-[0.98]">
            {t.h1a} <span className="text-[#FF6D1F]">{t.h1b}</span>
          </h1>
          <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[52ch]">
            {t.lede}
          </p>
        </div>
      </section>

      {/* Client grid */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-20">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {clients.map((c) => (
            <Link
              key={c.id}
              href={c.href as never}
              className={raisedCardClass('group bg-[#FDFCF9] p-6 flex flex-col gap-4')}
            >
              <div className="flex items-center gap-3">
                {c.logo ? (
                  <Image
                    src={c.logo}
                    alt=""
                    aria-hidden
                    width={24}
                    height={24}
                    className={`w-6 h-6 shrink-0 object-contain ${c.invert ? 'brightness-0' : ''}`}
                  />
                ) : null}
                <span className="text-[19px] font-bold tracking-[-0.015em] group-hover:text-[#FF6D1F] transition-colors">
                  {c.name}
                </span>
              </div>

              <div className="flex flex-col gap-1.5 font-mono text-[11px] text-[#A8A29B]">
                <span className="uppercase tracking-[0.14em]">{t.installKind[c.installKind]}</span>
                <span className="uppercase tracking-[0.14em]">
                  {t.platformsCount(c.platforms)}
                </span>
                {/* Stated on the card because it is the single biggest
                    difference between these clients: a terminal shows the tool
                    result as text, Claude draws the post card. */}
                {c.rendersPanels ? (
                  <span className="uppercase tracking-[0.14em] text-[#FF6D1F]">{t.panels}</span>
                ) : null}
              </div>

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

      {/* Onward */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24">
        <div className="flex items-center gap-4 mb-6">
          <span className="font-mono text-[11px] font-bold tracking-[0.24em] text-[#A8A29B] uppercase">
            {t.keepGoing}
          </span>
          <span className="grow h-px bg-[#EAE7E0]" />
        </div>
        <div className="flex flex-wrap gap-3.5">
          <OnwardLink href="/docs/mcp" label={t.linkDocs} />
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
        ])}
      />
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

const LABELS = {
  en: {
    eyebrow: 'Automate',
    h1a: 'Automate your socials from',
    h1b: 'the AI you already use',
    lede: 'Antwork connects over MCP, so drafting, scheduling and publishing happen in the assistant you already work in. One consent screen, no API key, and the same eight platforms whichever one you pick.',
    counts: (c: number, p: number) => `${c} clients · ${p} platforms`,
    installKind: {
      command: 'One command',
      paste: 'One value to paste',
      deeplink: 'One click',
    } as Record<string, string>,
    platformsCount: (n: number) => `${n} platforms`,
    panels: 'Renders panels',
    readMore: 'Read more',
    keepGoing: 'Keep going',
    linkDocs: 'Connection reference',
    linkSocials: 'All platforms',
    linkSkills: 'Open-source agent skills',
    ctaTitle: 'Your agent already writes. Let it post.',
    ctaBody:
      'One command, one consent screen, and every connected account is something you can just ask for.',
    ctaButton: 'Connect your AI',
  },
  es: {
    eyebrow: 'Automatiza',
    h1a: 'Automatiza tus redes desde',
    h1b: 'la IA que ya usas',
    lede: 'Antwork se conecta por MCP, así que redactar, programar y publicar ocurre en el asistente en el que ya trabajas. Una pantalla de consentimiento, sin claves de API, y las mismas ocho plataformas elijas el que elijas.',
    counts: (c: number, p: number) => `${c} clientes · ${p} plataformas`,
    installKind: {
      command: 'Un comando',
      paste: 'Un valor que pegar',
      deeplink: 'Un clic',
    } as Record<string, string>,
    platformsCount: (n: number) => `${n} plataformas`,
    panels: 'Renderiza paneles',
    readMore: 'Leer más',
    keepGoing: 'Sigue',
    linkDocs: 'Referencia de conexión',
    linkSocials: 'Todas las plataformas',
    linkSkills: 'Skills de agente de código abierto',
    ctaTitle: 'Tu agente ya escribe. Deja que publique.',
    ctaBody:
      'Un comando, una pantalla de consentimiento, y cada cuenta conectada pasa a ser algo que simplemente pides.',
    ctaButton: 'Conecta tu IA',
  },
} as const
