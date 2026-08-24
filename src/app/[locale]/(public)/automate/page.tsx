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
  getClientMark,
  getPlatformFacts,
  getPlatformMark,
  type AutomationLocale,
} from '@/lib/automation-pages'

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

  const platforms = (Object.keys(PLATFORM_TEXT_LIMITS) as (keyof typeof PLATFORM_TEXT_LIMITS)[]).map(
    (slug) => {
      const facts = getPlatformFacts(slug, l)
      return {
        slug,
        name: facts.displayName,
        mark: getPlatformMark(slug),
        textLimit: facts.textLimit,
        maxTotalItems: facts.maxTotalItems,
        href: `/socials/${slug}`,
      }
    }
  )

  const num = (n: number) => n.toLocaleString(isEs ? 'es-ES' : 'en-US')

  const clients = automationClients().map((id) => {
    const facts = getClientFacts(id)
    return {
      id,
      name: facts.name,
      mark: getClientMark(id),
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
                {c.mark ? (
                  <Image
                    src={c.mark.src}
                    alt=""
                    aria-hidden
                    width={24}
                    height={24}
                    className={`w-6 h-6 shrink-0 object-contain ${
                      c.mark.invert ? 'brightness-0' : ''
                    }`}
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

      {/* What you can ask for. The client grid above says which assistants
          work; this says what the job actually looks like once one is
          connected, which is the question the grid cannot answer. */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24">
        <div className="flex flex-col gap-3.5 mb-7">
          <span className="w-7 h-0.5 bg-[#FF6D1F]" aria-hidden="true" />
          <h2 className="text-[28px] md:text-[38px] font-bold tracking-[-0.025em] leading-[1.1]">
            {t.asksTitle}
          </h2>
        </div>
        <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[62ch] mb-8">
          {t.asksIntro}
        </p>
        <div className="flex flex-col gap-5">
          {t.asks.map((a, i) => (
            <article
              key={i}
              className={raisedCardClass(
                'grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6 md:gap-10 p-6 md:p-8 bg-[#FDFCF9]'
              )}
            >
              <p className="text-[18px] md:text-[20px] leading-[1.45] font-medium">
                &ldquo;{a.prompt}&rdquo;
              </p>
              <div className="flex items-start gap-3">
                <span className="mt-2.5 w-4 h-0.5 bg-[#FF6D1F] shrink-0" aria-hidden="true" />
                <p className="font-sans text-[15px] leading-[1.7] text-[#555555]">{a.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Platforms. The leaves link down to a single platform page; the index
          never reached them, so /socials/<platform> had one contextual way in. */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24">
        <div className="flex flex-col gap-3.5 mb-7">
          <span className="w-7 h-0.5 bg-[#FF6D1F]" aria-hidden="true" />
          <h2 className="text-[28px] md:text-[38px] font-bold tracking-[-0.025em] leading-[1.1]">
            {t.platformsTitle}
          </h2>
        </div>
        <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555] max-w-[62ch] mb-8">
          {t.platformsIntro}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {platforms.map((p) => (
            <Link
              key={p.slug}
              href={p.href as never}
              className={raisedCardClass('group bg-[#FDFCF9] p-5 flex flex-col gap-3')}
            >
              <div className="flex items-center gap-2.5">
                {p.mark ? (
                  <Image
                    src={p.mark.src}
                    alt=""
                    aria-hidden
                    width={20}
                    height={20}
                    className={`w-5 h-5 shrink-0 object-contain ${
                      p.mark.invert ? 'brightness-0' : ''
                    }`}
                    unoptimized
                  />
                ) : null}
                <span className="text-[15.5px] font-bold tracking-[-0.015em] group-hover:text-[#FF6D1F] transition-colors">
                  {p.name}
                </span>
              </div>
              <div className="flex flex-col gap-1 font-mono text-[11px] text-[#A8A29B] uppercase tracking-[0.14em]">
                <span>{t.charsLine(num(p.textLimit))}</span>
                <span>{t.mediaLine(p.maxTotalItems)}</span>
              </div>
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
    asksTitle: 'What the job looks like once it is connected.',
    asksIntro:
      'Antwork does not add a chat box, a calendar view or a second inbox to your day. It adds tools your assistant can call, so the work happens in the conversation you were already having. These are the asks that carry most of it.',
    asks: [
      {
        prompt: 'Write me a LinkedIn post about the migration we shipped this week.',
        body: 'Before drafting, the agent pulls the workspace context: your name and site, which account it is writing for, and the recent posts already published on that account. The draft comes back in the voice of the account rather than the voice of a language model, and inside that network\u2019s character limit.',
      },
      {
        prompt: 'Same idea for X, Threads and Instagram.',
        body: 'One post per account, grouped under a shared campaign so they stay findable together. Each is written against its own limits rather than one text truncated four times \u2014 3,000 characters on LinkedIn and 280 on X are not the same post.',
      },
      {
        prompt: 'Queue it for Tuesday at 09:00.',
        body: 'Scheduling hands the post to a timed job on Antwork\u2019s side. Your laptop can be shut and the assistant closed; the post still goes out, and comes back with a published state you can ask about later.',
      },
      {
        prompt: 'What is in the calendar for next week?',
        body: 'Drafts, scheduled posts and published ones are all readable from the same tools. In clients that render panels you get the calendar as an interactive card; in a terminal you get the same data as text.',
      },
      {
        prompt: 'How did last month do?',
        body: 'Published posts carry their metrics back, per account and per post. That matters less as a dashboard than as an input: the next draft can be written against what actually performed rather than what you remember performing.',
      },
    ] as { prompt: string; body: string }[],
    platformsTitle: 'Eight platforms, and the limits behind each.',
    platformsIntro:
      'Every client above reaches the same eight networks. What changes between them is not the connection but the rules: how long the text can be, how many files fit, whether an image and a video can share a post. Antwork checks a draft against these before publishing, so a rejection happens in the chat rather than on the network.',
    charsLine: (n: string) => `${n} chars`,
    mediaLine: (n: number) => `${n} media`,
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
    asksTitle: 'C\u00f3mo es el trabajo una vez conectado.',
    asksIntro:
      'Antwork no a\u00f1ade un chat, un calendario ni una segunda bandeja a tu d\u00eda. A\u00f1ade herramientas que tu asistente puede llamar, as\u00ed que el trabajo ocurre en la conversaci\u00f3n que ya ten\u00edas. Estos son los encargos que se llevan la mayor parte.',
    asks: [
      {
        prompt: 'Escr\u00edbeme un post de LinkedIn sobre la migraci\u00f3n que hemos lanzado esta semana.',
        body: 'Antes de redactar, el agente recoge el contexto del workspace: tu nombre y tu web, para qu\u00e9 cuenta escribe y las publicaciones recientes de esa cuenta. El borrador vuelve con la voz de la cuenta y no con la de un modelo de lenguaje, y dentro del l\u00edmite de caracteres de esa red.',
      },
      {
        prompt: 'La misma idea para X, Threads e Instagram.',
        body: 'Una publicaci\u00f3n por cuenta, agrupadas bajo una campa\u00f1a com\u00fan para que sigan encontr\u00e1ndose juntas. Cada una se escribe contra sus propios l\u00edmites en vez de recortar un mismo texto cuatro veces: 3.000 caracteres en LinkedIn y 280 en X no son el mismo post.',
      },
      {
        prompt: 'Prog\u00e1malo para el martes a las 09:00.',
        body: 'Programar entrega la publicaci\u00f3n a un trabajo con hora del lado de Antwork. Puedes cerrar el port\u00e1til y el asistente; la publicaci\u00f3n sale igual y vuelve con un estado que puedes consultar despu\u00e9s.',
      },
      {
        prompt: '\u00bfQu\u00e9 hay en el calendario de la semana que viene?',
        body: 'Borradores, programados y publicados se leen con las mismas herramientas. En los clientes que renderizan paneles recibes el calendario como una tarjeta interactiva; en una terminal recibes los mismos datos en texto.',
      },
      {
        prompt: '\u00bfC\u00f3mo fue el mes pasado?',
        body: 'Las publicaciones vuelven con sus m\u00e9tricas, por cuenta y por post. Importa menos como panel que como material de partida: el siguiente borrador se escribe sobre lo que funcion\u00f3 de verdad y no sobre lo que recuerdas.',
      },
    ] as { prompt: string; body: string }[],
    platformsTitle: 'Ocho plataformas, y los l\u00edmites de cada una.',
    platformsIntro:
      'Todos los clientes de arriba llegan a las mismas ocho redes. Lo que cambia entre ellas no es la conexi\u00f3n sino las reglas: cu\u00e1nto puede ocupar el texto, cu\u00e1ntos archivos caben, si una imagen y un v\u00eddeo pueden ir en la misma publicaci\u00f3n. Antwork comprueba el borrador contra ellas antes de publicar, as\u00ed que un rechazo ocurre en el chat y no en la red.',
    charsLine: (n: string) => `${n} caracteres`,
    mediaLine: (n: number) => `${n} archivos`,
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
