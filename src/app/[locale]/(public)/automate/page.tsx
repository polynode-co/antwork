import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { ArrowRight, ArrowUpRight, Plug } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import {
  AutomateHero,
  CardLink,
  ContextBar,
  GUTTER,
  Mark,
  OnwardLinks,
  Section,
} from '@/components/automate/automate-chrome'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import {
  automationSlug,
  automationClients,
  getClientFacts,
  getClientMark,
  getPlatformFacts,
  getPlatformMark,
  type AutomationLocale,
} from '@/lib/automation-pages'
import { StartLink } from '@/components/marketing/start-link'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { NetworkConstellation } from '@/components/landing/v5/network-constellation'
import { networkHref, orbitAgents, orbitCopy, orbitNetworks } from '@/components/landing/v5/constellation-marks'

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
      ? 'Conecta Antwork a Claude, ChatGPT, Cursor, VS Code, Codex, OpenClaw, Claude Code o Gemini CLI y publica en nueve plataformas sin salir del chat.'
      : 'Connect Antwork to Claude, ChatGPT, Cursor, VS Code, Codex, OpenClaw, Claude Code or Gemini CLI and post to nine platforms without leaving the chat.',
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
        href: networkHref(slug),
      }
    }
  )

  const orbit = orbitCopy(locale)

  const num = (n: number) => n.toLocaleString(isEs ? 'es-ES' : 'en-US')

  const clients = automationClients().map((id) => {
    const facts = getClientFacts(id)
    return {
      id,
      name: facts.name,
      mark: getClientMark(id),
      installKind: facts.installKind,
      href: `/automate/${automationSlug(id)}`,
    }
  })
  // Claude and ChatGPT are the best-known clients, so they
  // lead; the rest keep the matrix order.
  const FEATURED = ['claude-desktop', 'chatgpt']
  const featured = FEATURED.flatMap((id) => clients.filter((c) => c.id === id))
  const rest = clients.filter((c) => !FEATURED.includes(c.id))

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <ContextBar
        crumbs={[{ label: 'Antwork', href: '/' }, { label: t.eyebrow }]}
        note={t.counts(clients.length, platformCount)}
      />

      <AutomateHero
        eyebrow={t.eyebrow}
        title={
          <>
            {t.h1a} <span className="text-flame">{t.h1b}</span>
          </>
        }
        lede={t.lede}
        chips={[
          { label: t.chipClients, value: String(clients.length) },
          { label: t.chipPlatforms, value: String(platformCount) },
          { label: t.chipKeys, value: '0' },
          { label: t.chipStart, value: t.chipStartValue, accent: true },
        ]}
        cta={{
          href: '/login',
          label: t.ctaButton,
          secondary: { href: '#clients', label: t.heroSecondary },
        }}
        // The landing's orbit beside the headline: every agent and every
        // network as one picture, each mark a link into its hub or platform
        // page. The grids below keep the per-client and per-platform text.
        aside={
          <NetworkConstellation
            inner={{ marks: orbitAgents(), label: orbit.agentsRing }}
            outer={{ marks: orbitNetworks(locale), label: orbit.networksRing }}
            compact
            labelGround="bg-paper"
          />
        }
      />

      {/* Client grid, "C — Featured cells" in antwork.pen (2026-10-22). The
          two clients that bring the traffic lead with a sentence each; the
          rest share one ruled grid, and its last cell points any other MCP
          client at the docs instead of leaving the slot empty. */}
      <Section id="clients" title={t.clientsTitle} meta={t.counts(clients.length, platformCount)}>
        <div className="flex flex-col gap-px border border-rule bg-rule">
          <div className="grid grid-cols-1 gap-px md:grid-cols-2">
            {featured.map((c) => (
              <Link
                key={c.id}
                href={c.href as never}
                className="group flex flex-col gap-4 bg-paper p-6 transition-colors hover:bg-flame-tint md:p-7"
              >
                <span className="flex items-center gap-4">
                  <Mark mark={c.mark} label={c.name} size="lg" />
                  <span className="flex flex-col gap-1">
                    <span className="font-sans text-[22px] font-bold leading-tight tracking-[-0.01em] text-ink">{c.name}</span>
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C857D]">
                      {t.chatApp} · {t.installKind[c.installKind]}
                    </span>
                  </span>
                </span>
                <span className="max-w-[440px] font-sans text-[14.5px] leading-[1.55] text-ink-soft">{t.featured[c.id]}</span>
                <span className="mt-auto inline-flex items-center gap-2 font-sans text-[14px] font-semibold text-flame">
                  {t.connect(c.name)}
                  <ArrowRight aria-hidden className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-px lg:grid-cols-5">
            {[...rest, { id: 'any', name: t.anyClient, mark: null, installKind: 'url', href: '/docs/mcp' }].map((c) => (
              <Link
                key={c.id}
                href={c.href as never}
                className={cn(
                  'group flex min-h-[132px] flex-col justify-between gap-4 p-5 transition-colors hover:bg-white',
                  c.id === 'any' ? 'bg-band' : 'bg-paper'
                )}
              >
                <span className="flex items-start justify-between">
                  {c.id !== 'any' ? (
                    <Mark mark={c.mark} label={c.name} size="md" />
                  ) : (
                    <span className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-[3px] border border-[#D8D3C9]">
                      <Plug aria-hidden className="h-4 w-4 text-ink-soft" />
                    </span>
                  )}
                  <ArrowUpRight aria-hidden className="h-4 w-4 text-[#B8B2AA] transition-colors group-hover:text-ink" />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="font-sans text-[15.5px] font-semibold text-ink">{c.name}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C857D]">
                    {c.id === 'any' ? t.anyClientLine : t.installKind[c.installKind]}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </Section>

      {/* What you can ask for. The client grid above says which assistants
          work; this says what the job actually looks like once one is
          connected, which is the question the grid cannot answer. */}
      <Section title={t.asksTitle} intro={t.asksIntro}>
        <div className="flex flex-col">
          {t.asks.map((a, i) => (
            <article
              key={i}
              className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-4 md:gap-10 py-6 border-b border-rule last:border-b-0"
            >
              <p className="font-ibm-plex text-[17px] md:text-[19px] leading-[1.4] font-semibold text-ink">
                &ldquo;{a.prompt}&rdquo;
              </p>
              <p className="font-sans text-[14.5px] leading-[24px] text-ink-soft">{a.body}</p>
            </article>
          ))}
        </div>
      </Section>

      {/* Platforms. The leaves link down to a single platform page; the index
          never reached them, so /socials/<platform> had one contextual way in. */}
      <Section title={t.platformsTitle} intro={t.platformsIntro}>
        <div className={GRID_3}>
          {platforms.map((p) => (
            <CardLink
              key={p.slug}
              href={p.href}
              name={p.name}
              mark={p.mark}
              lines={[t.charsLine(num(p.textLimit)), t.mediaLine(p.maxTotalItems)]}
            />
          ))}
        </div>
      </Section>

      <OnwardLinks
        label={t.keepGoing}
        links={[
          { href: '/docs/mcp', label: t.linkDocs },
          { href: '/socials', label: t.linkSocials },
          { href: '/docs/skills', label: t.linkSkills },
        ]}
      />

      <LandingFooter
        cta={{
          title: t.ctaTitle,
          description: t.ctaBody,
          // Just the start button: the footer's "Connect your AI" points here.
          action: (
            <StartLink label={t.ctaButton} className={raisedButtonClass('primary', 'lg', 'justify-center self-start md:self-end')} />
          ),
        }}
      />

      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
          { name: t.eyebrow, url: `${siteConfig.url}${localePath}/automate` },
        ])}
      />
    </div>
  )
}

/** The platform grid: nine since Bluesky, so three to a row leaves no orphan. */
const GRID_3 = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5'

/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

const LABELS = {
  en: {
    eyebrow: 'Automate',
    clientsTitle: 'Every assistant that can drive it.',
    chipClients: 'Clients',
    chipPlatforms: 'Platforms',
    chipKeys: 'API keys',
    chipStart: 'To start',
    chipStartValue: 'free',
    heroSecondary: 'See the clients',
    h1a: 'Automate your socials from',
    h1b: 'the AI you already use',
    lede: 'Antwork connects over MCP, so drafting, scheduling and publishing happen in the assistant you already work in. One consent screen, no API key, and the same nine platforms whichever one you pick.',
    counts: (c: number, p: number) => `${c} clients · ${p} platforms`,
    installKind: {
      command: 'One command',
      paste: 'One value to paste',
      deeplink: 'One click',
    } as Record<string, string>,
    chatApp: 'Chat app',
    featured: {
      'claude-desktop': 'Add Antwork as a connector, then ask Claude to plan, draft and schedule your week.',
      chatgpt: 'Turn on the Antwork app and ChatGPT drafts and posts for you, once you approve each post.',
    } as Record<string, string>,
    connect: (name: string) => `Connect ${name}`,
    anyClient: 'Any MCP client',
    anyClientLine: 'One URL · docs',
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
        body: 'Drafts, scheduled posts and published ones are all readable from the same tools. Every client gets them as text, with a link to the calendar in Antwork for the full view.',
      },
      {
        prompt: 'How did last month do?',
        body: 'Published posts carry their metrics back, per account and per post. That matters less as a dashboard than as an input: the next draft can be written against what actually performed rather than what you remember performing.',
      },
    ] as { prompt: string; body: string }[],
    platformsTitle: 'Nine platforms, and the limits behind each.',
    platformsIntro:
      'Every client above reaches the same nine networks. What changes between them is not the connection but the rules: how long the text can be, how many files fit, whether an image and a video can share a post. Antwork checks a draft against these before publishing, so a rejection happens in the chat rather than on the network.',
    charsLine: (n: string) => `${n} chars`,
    mediaLine: (n: number) => `${n} media`,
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
    clientsTitle: 'Los asistentes que pueden manejarlo.',
    chipClients: 'Clientes',
    chipPlatforms: 'Plataformas',
    chipKeys: 'Claves API',
    chipStart: 'Empezar',
    chipStartValue: 'gratis',
    heroSecondary: 'Ver los clientes',
    h1a: 'Automatiza tus redes desde',
    h1b: 'la IA que ya usas',
    lede: 'Antwork se conecta por MCP, así que redactar, programar y publicar ocurre en el asistente en el que ya trabajas. Una pantalla de consentimiento, sin claves de API, y las mismas nueve plataformas elijas el que elijas.',
    counts: (c: number, p: number) => `${c} clientes · ${p} plataformas`,
    installKind: {
      command: 'Un comando',
      paste: 'Un valor que pegar',
      deeplink: 'Un clic',
    } as Record<string, string>,
    chatApp: 'App de chat',
    featured: {
      'claude-desktop': 'A\u00f1ade Antwork como conector y pide a Claude que planifique, redacte y programe tu semana.',
      chatgpt: 'Activa la app de Antwork y ChatGPT redacta y publica por ti, cuando apruebas cada publicaci\u00f3n.',
    } as Record<string, string>,
    connect: (name: string) => `Conecta ${name}`,
    anyClient: 'Cualquier cliente MCP',
    anyClientLine: 'Una URL · docs',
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
        body: 'Borradores, programados y publicados se leen con las mismas herramientas. Todos los clientes los reciben en texto, con un enlace al calendario de Antwork para verlo entero.',
      },
      {
        prompt: '\u00bfC\u00f3mo fue el mes pasado?',
        body: 'Las publicaciones vuelven con sus m\u00e9tricas, por cuenta y por post. Importa menos como panel que como material de partida: el siguiente borrador se escribe sobre lo que funcion\u00f3 de verdad y no sobre lo que recuerdas.',
      },
    ] as { prompt: string; body: string }[],
    platformsTitle: 'Nueve plataformas, y los l\u00edmites de cada una.',
    platformsIntro:
      'Todos los clientes de arriba llegan a las mismas nueve redes. Lo que cambia entre ellas no es la conexi\u00f3n sino las reglas: cu\u00e1nto puede ocupar el texto, cu\u00e1ntos archivos caben, si una imagen y un v\u00eddeo pueden ir en la misma publicaci\u00f3n. Antwork comprueba el borrador contra ellas antes de publicar, as\u00ed que un rechazo ocurre en el chat y no en la red.',
    charsLine: (n: string) => `${n} caracteres`,
    mediaLine: (n: number) => `${n} archivos`,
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
