import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import {
  AutomateHero,
  ContextBar,
  GUTTER,
  OnwardLinks,
  Section,
} from '@/components/automate/automate-chrome'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import {
  automationSlug,
  automationClients,
  automateSourcesByKind,
  SOURCE_KIND_LABELS,
  getClientFacts,
  getClientMark,
  getPlatformFacts,
  getPlatformMark,
  AUTOMATION_LEAF_PAGES,
  PLATFORM_ANGLE,
  type AutomationLocale,
} from '@/lib/automation-pages'
import { StartLink } from '@/components/marketing/start-link'
import { SourceGroups } from '@/components/automate/source-groups'
import { AgentNetworkSwitchboard } from '@/components/automate/agent-network-switchboard'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { NetworkConstellation } from '@/components/landing/v5/network-constellation'
import { networkHref, orbitAgents, orbitCopy, orbitNetworks } from '@/components/landing/v5/constellation-marks'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

const PLATFORM_COUNT = PUBLIC_PLATFORMS.length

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
      ? `Conecta Antwork a Claude, ChatGPT, Claude Code, Codex, Cursor, n8n, Make, Zapier y más, y publica en ${PLATFORM_COUNT} plataformas desde la herramienta que ya usas.`
      : `Connect Antwork to Claude, ChatGPT, Claude Code, Codex, Cursor, n8n, Make, Zapier and more, and post to ${PLATFORM_COUNT} platforms from the tool you already use.`,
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

  const platformCount = PLATFORM_COUNT

  const platforms = (PUBLIC_PLATFORMS as (keyof typeof PLATFORM_TEXT_LIMITS)[]).map(
    (slug) => {
      const facts = getPlatformFacts(slug, l)
      // What Antwork posts there: the platform's key facts, or its one-line
      // lede where it has none.
      const angle = PLATFORM_ANGLE[slug]?.[l]
      const keyFacts = angle?.keyFacts?.map((k) => k.title) ?? []
      return {
        slug,
        name: facts.displayName,
        mark: getPlatformMark(slug),
        href: networkHref(slug),
        detail: keyFacts.length ? keyFacts.join(' · ') : (angle?.lede ?? ''),
      }
    }
  )

  const orbit = orbitCopy(locale)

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
  // Every place you post from, grouped by the kind each source declares
  // (`sourceKind` on MCP_CLIENTS, `kind` on AUTOMATE_STANDALONE_SOURCES), so a
  // new source lands in its group without an edit here.
  const sourceGroups = automateSourcesByKind().map(({ kind, sources }) => ({
    key: kind,
    title: SOURCE_KIND_LABELS[kind][l].title,
    blurb: SOURCE_KIND_LABELS[kind][l].blurb,
    items: sources.map((s) => ({ name: s.name, href: s.href, mark: s.mark })),
  }))
  const sourceCount = sourceGroups.reduce((n, g) => n + g.items.length, 0)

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
        lede={t.lede(platformCount)}
        chips={[
          { label: t.chipClients, value: String(clients.length) },
          { label: t.chipPlatforms, value: String(platformCount) },
          { label: t.chipStart, value: t.chipStartValue, accent: true },
        ]}
        cta={{
          href: '/login',
          label: t.ctaButton,
          secondary: { href: '#sources', label: t.heroSecondary },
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

      {/* Every source, by kind: chat apps, coding agents, agents and bots,
          automation tools and messaging apps. Each tile is that source's hub;
          the switchboard below pairs the MCP clients with a network. */}
      <Section id="sources" title={t.sourcesTitle} meta={t.sourcesMeta(sourceCount)} intro={t.sourcesIntro}>
        <SourceGroups groups={sourceGroups} />
      </Section>

      {/* Agents × networks through Antwork ("A — Switchboard" on desktop,
          "C — Sentence builder" on phones, antwork.pen 2026-10-22). It replaced
          the per-platform limits grid: limits matter while drafting, and
          Antwork enforces them then; a reader of this hub is still choosing a
          pair. Every pick lands on that pair's guide or the agent's page. It
          also replaced the agents grid that opened the page, which listed the
          same eleven clients a second time. */}
      <Section id="clients" title={t.routesTitle} meta={t.counts(clients.length, platformCount)}>
        <AgentNetworkSwitchboard
          locale={l}
          agents={clients.map((c) => ({ id: c.id, name: c.name, mark: c.mark, installKind: c.installKind, href: c.href }))}
          networks={platforms.map((p) => ({ slug: p.slug, name: p.name, mark: p.mark, href: p.href, detail: p.detail }))}
          guides={AUTOMATION_LEAF_PAGES.map((g) => `${g.client}:${g.platform}`)}
          initial={{ agent: 'claude-desktop', network: 'instagram' }}
        />
      </Section>

      {/* What you can ask for. The switchboard above says which assistants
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

      <OnwardLinks
        label={t.keepGoing}
        links={[
          { href: '/docs/mcp', label: t.linkDocs },
          { href: '/socials', label: t.linkSocials },
          { href: '/integrations', label: t.linkIntegrations },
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


/* -------------------------------------------------------------------------- */
/* Locale-static chrome                                                        */
/* -------------------------------------------------------------------------- */

const LABELS = {
  en: {
    eyebrow: 'Automate',
    chipClients: 'Clients',
    chipPlatforms: 'Platforms',
    chipStart: 'To start',
    chipStartValue: 'free',
    heroSecondary: 'Pick your AI',
    h1a: 'Automate your socials from',
    h1b: 'the AI you already use',
    lede: (p: number) =>
      `Drafting, scheduling and publishing happen in the tool you already work in. AI agents connect over MCP with one consent screen and no API key; automation tools like Make and Zapier use an Antwork API key. Every one reaches the same ${p} platforms.`,
    counts: (c: number, p: number) => `${c} clients · ${p} platforms`,
    installKind: {
      command: 'One command',
      paste: 'One value to paste',
      deeplink: 'One click',
    } as Record<string, string>,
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
        // One video to three networks from one chat (#2956), kept beside
        // the Instagram ask rather than ahead of it.
        prompt: 'Turn this video into a YouTube Short, a TikTok and an Instagram Reel.',
        body: 'The video is attached once, from the chat, a link or your Antwork library, and becomes one post with a version for each network: a title and description on YouTube, a caption each on TikTok and Instagram. Each version goes out on its own, so a problem on one network never holds up the other two.',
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
    routesTitle: 'Your AI, through Antwork, to every network.',
    keepGoing: 'Keep going',
    linkDocs: 'Connection reference',
    linkSocials: 'All platforms',
    linkIntegrations: 'All integrations',
    sourcesTitle: 'Where you post from, by kind.',
    sourcesMeta: (n: number) => `${n} sources`,
    sourcesIntro:
      'Each source has its own page with its setup. Chat apps, coding agents and agents connect over MCP with one sign-in; automation tools build drafts from a trigger; messaging apps reach Antwork through an agent you run.',
    linkSkills: 'Open-source agent skills',
    ctaTitle: 'Your agent already writes. Let it post.',
    ctaBody:
      'One command, one consent screen, and every connected account is something you can just ask for.',
    ctaButton: 'Connect your AI',
  },
  es: {
    eyebrow: 'Automatiza',
    chipClients: 'Clientes',
    chipPlatforms: 'Plataformas',
    chipStart: 'Empezar',
    chipStartValue: 'gratis',
    heroSecondary: 'Elige tu IA',
    h1a: 'Automatiza tus redes desde',
    h1b: 'la IA que ya usas',
    lede: (p: number) =>
      `Redactar, programar y publicar ocurre en la herramienta en la que ya trabajas. Los agentes de IA se conectan por MCP con una pantalla de consentimiento y sin clave de API; herramientas de automatización como Make y Zapier usan una clave de API de Antwork. Todas llegan a las mismas ${p} plataformas.`,
    counts: (c: number, p: number) => `${c} clientes · ${p} plataformas`,
    installKind: {
      command: 'Un comando',
      paste: 'Un valor que pegar',
      deeplink: 'Un clic',
    } as Record<string, string>,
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
        prompt: 'Convierte este v\u00eddeo en un Short de YouTube, un TikTok y un Reel de Instagram.',
        body: 'El v\u00eddeo se adjunta una vez, desde el chat, un enlace o tu biblioteca de Antwork, y se convierte en una publicaci\u00f3n con una versi\u00f3n para cada red: t\u00edtulo y descripci\u00f3n en YouTube, y un texto propio en TikTok y en Instagram. Cada versi\u00f3n sale por su cuenta, as\u00ed que un problema en una red nunca frena a las otras dos.',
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
    routesTitle: 'Tu IA, a trav\u00e9s de Antwork, a cada red.',
    keepGoing: 'Sigue',
    linkDocs: 'Referencia de conexión',
    linkSocials: 'Todas las plataformas',
    linkIntegrations: 'Todas las integraciones',
    sourcesTitle: 'Desde dónde publicas, por tipo.',
    sourcesMeta: (n: number) => `${n} orígenes`,
    sourcesIntro:
      'Cada origen tiene su página con su configuración. Las apps de chat, los agentes de código y los agentes se conectan por MCP con un inicio de sesión; las herramientas de automatización crean borradores a partir de un disparador; las apps de mensajería llegan a Antwork a través de un agente que tú ejecutas.',
    linkSkills: 'Skills de agente de código abierto',
    ctaTitle: 'Tu agente ya escribe. Deja que publique.',
    ctaBody:
      'Un comando, una pantalla de consentimiento, y cada cuenta conectada pasa a ser algo que simplemente pides.',
    ctaButton: 'Conecta tu IA',
  },
} as const
