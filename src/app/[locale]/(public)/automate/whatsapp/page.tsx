import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, Check, LayoutGrid, MessageCircle, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { generatePageMetadata, breadcrumbStructuredData, faqStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { AutomateHero, ContextBar, GUTTER, Mark } from '@/components/automate/automate-chrome'
import { AntworkLinks, ChatWindow, DraftQuote, ReplyText, ToolChip, UserTurn } from '@/components/automate/chat-proof'
import { CopyButton } from '@/components/docs/copy-button'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { getClientFacts, getClientMark, type AutomationLocale } from '@/lib/automation-pages'
import { ANTWORK_MCP_URL, type McpClientId } from '@/lib/mcp-install'

export const revalidate = 3600

/**
 * `/automate/whatsapp` — Antwork from a WhatsApp chat.
 *
 * WhatsApp is not an AI client, so this is not a `/automate/<client>` hub: it
 * routes to the three assistants that both live in WhatsApp and take Antwork's
 * MCP server, and says what each costs you in setup. Antwork has no WhatsApp
 * number of its own; nothing here implies one.
 *
 * Sources, read 2026-10-24, and nothing claimed beyond them:
 *   - Muse: Meta offers it in the app, on the web and in WhatsApp (US, Canada),
 *     and adds a custom connector from a chat message. Same sources as the
 *     Muse angle in `automation-pages.ts`; not run end to end by us.
 *   - OpenClaw: docs.openclaw.ai/channels/whatsapp. WhatsApp Web (Baileys),
 *     plugin install, then QR-only login as a linked device; the gateway owns
 *     that session.
 *   - Hermes Agent: hermes-agent.nousresearch.com docs, messaging/whatsapp and
 *     features/mcp. Baileys bridge, a dedicated number recommended for bot
 *     mode, unofficial with "a small risk" of restrictions; the gateway reloads
 *     MCP servers but never opens a browser, so OAuth runs from a terminal.
 */

const ROUTES = ['muse', 'openclaw', 'hermes'] as const satisfies readonly McpClientId[]
type Route = (typeof ROUTES)[number]

type PageParams = { locale: string }

export async function generateMetadata({ params }: { params: Promise<PageParams> }): Promise<Metadata> {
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
    path: '/automate/whatsapp',
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<PageParams> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const l: AutomationLocale = locale === 'es' ? 'es' : 'en'
  const localePath = l === 'es' ? '/es' : ''
  const t = LABELS[l]

  // Counted from the rules file rather than typed, like every number here.
  const platformCount = Object.keys(PLATFORM_TEXT_LIMITS).length

  const routes = ROUTES.map((id) => {
    const facts = getClientFacts(id)
    return { id, name: facts.name, mark: getClientMark(id), install: facts.install, copy: t.routes[id] }
  })
  const faq = t.faq(platformCount)

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <ContextBar crumbs={[{ label: t.crumb, href: '/automate' }, { label: 'WhatsApp' }]} note={t.contextNote} />

      <AutomateHero
        eyebrow={t.heroEyebrow}
        title={t.h1}
        lede={t.lede}
        fine={t.fine}
        mark={
          <span className="flex items-center gap-2">
            {routes.map((r) => (
              <Mark key={r.id} mark={r.mark} label={r.name} size="md" />
            ))}
          </span>
        }
        cta={{
          href: '#assistants',
          label: t.pickAssistant,
          secondary: { href: '#compare', label: t.compareLink },
        }}
        aside={<WhatsAppProof t={t} />}
      />

      {/* The extractable answer: it names the three routes and the protocol,
          so it survives being lifted into an AI answer away from the page. */}
      <Band eyebrow={t.shortAnswer} title={t.shortQuestion} alt>
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-10 p-6 md:p-8 bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_4px_0_0_theme(colors.lift)]">
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <p className="font-ibm-plex text-[22px] font-bold text-ink">{t.yesLine}</p>
            <p className="font-sans text-[15.5px] leading-[26px] text-ink-soft">{t.answer(platformCount)}</p>
          </div>
          <ul className="lg:w-[380px] shrink-0 flex flex-col gap-4 lg:pl-8 lg:border-l border-rule">
            {t.facts.map((fact, i) => {
              const Icon = [MessageCircle, LayoutGrid, ShieldCheck][i] ?? Check
              return (
                <li key={fact.title} className="flex gap-3">
                  <Icon aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
                  <span className="flex flex-col gap-[3px]">
                    <span className="font-sans text-[14px] font-semibold text-ink">{fact.title}</span>
                    <span className="font-sans text-[13px] leading-[19px] text-ink-soft">{fact.body}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      </Band>

      {/* The routing job: one card per assistant, each with its setup in three
          lines and the way into its full guide. */}
      <Band id="assistants" eyebrow={t.routesEyebrow} title={t.routesTitle} sub={t.routesSub}>
        <ul className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {routes.map((r) => (
            <li key={r.id} className="flex flex-col gap-4 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <span className="flex items-center gap-2.5">
                <Mark mark={r.mark} label={r.name} size="md" />
                <span className="font-ibm-plex text-[19px] font-bold text-ink">{r.name}</span>
                <span className="ml-auto px-2 py-1 bg-band border border-rule rounded-full font-mono text-[10.5px] tracking-[0.04em] text-ink-soft">
                  {r.copy.tag}
                </span>
              </span>
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{r.copy.who}</span>
              <ol className="flex flex-col gap-2.5">
                {r.copy.steps.map((step, i) => (
                  <li key={step} className="flex gap-2.5">
                    <span className="w-5 h-5 shrink-0 mt-[1px] flex items-center justify-center rounded-full bg-ink font-mono text-[10.5px] font-bold text-white">
                      {i + 1}
                    </span>
                    <span className="font-sans text-[13.5px] leading-[21px] text-ink [overflow-wrap:anywhere]">{step}</span>
                  </li>
                ))}
              </ol>
              {/* The value the first step needs, with Copy: the URL Muse takes,
                  or the command for the two self-hosted agents. */}
              <span className="flex items-center gap-2 pl-3 pr-2 py-2 bg-band border border-rule rounded-[4px]">
                <span className="flex-1 min-w-0 break-all font-mono text-[11.5px] leading-[17px] text-ink">
                  {r.id === 'muse' ? ANTWORK_MCP_URL : r.install}
                </span>
                <CopyButton value={r.id === 'muse' ? ANTWORK_MCP_URL : r.install} label={t.copy} copiedLabel={t.copied} iconOnly />
              </span>
              <Link
                href={`/automate/${r.id}` as never}
                className="mt-auto inline-flex items-center gap-1.5 font-sans text-[13.5px] font-semibold text-flame hover:text-ink transition-colors"
              >
                {t.fullGuide(r.name)}
                <ArrowRight aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2.5} />
              </Link>
            </li>
          ))}
        </ul>
      </Band>

      {/* The three, compared on what a reader actually trades off. */}
      <Band id="compare" eyebrow={t.compareEyebrow} title={t.compareTitle} alt>
        <div className="md:hidden flex flex-col gap-3">
          {routes.map((r, ci) => (
            <div key={r.id} className="flex flex-col rounded-[6px] overflow-hidden border-[1.5px] border-[#D8D3C9] bg-paper">
              <span className="px-4 py-3 font-sans text-[14px] font-bold text-white bg-ink">{r.name}</span>
              <dl className="flex flex-col">
                {t.compareRows.map((row) => (
                  <div key={row[0]} className="flex flex-col gap-0.5 px-4 py-2.5 border-t border-rule first:border-t-0">
                    <dt className="font-mono text-[10.5px] font-semibold tracking-[0.04em] text-[#8C857D]">{row[0]}</dt>
                    <dd className="font-sans text-[14px] leading-[20px] text-ink">{row[ci + 1]}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[700px] border-separate border-spacing-0 border-[1.5px] border-ink rounded-[6px] overflow-hidden bg-paper text-left">
            <thead>
              <tr>
                <th className="w-[200px] bg-ink px-[18px] py-3.5" />
                {routes.map((r) => (
                  <th key={r.id} scope="col" className="px-[18px] py-3.5 bg-ink font-sans text-[13.5px] font-bold text-white">
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.compareRows.map((row) => (
                <tr key={row[0]}>
                  <th scope="row" className="px-[18px] py-[13px] bg-band border-t border-rule font-mono text-[11.5px] font-semibold tracking-[0.03em] text-[#8C857D] align-middle">
                    {row[0]}
                  </th>
                  {row.slice(1).map((cell, i) => (
                    <td key={i} className="px-[18px] py-[13px] border-t border-rule font-sans text-[14px] leading-[20px] text-ink align-middle">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* Said once, plainly, rather than left to a footnote: both
            self-hosted routes link WhatsApp the way WhatsApp Web does. */}
        <div className="flex items-start gap-3 px-[18px] py-3.5 bg-flame-tint border border-[#F2C9A8] rounded-[6px]">
          <TriangleAlert aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
          <p className="font-sans text-[14px] leading-[21px] text-ink">{t.bridgeNote}</p>
        </div>
      </Band>

      <Band id="prompts" eyebrow={t.promptsEyebrow} title={t.promptsTitle} sub={t.promptsSub}>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {t.prompts.map((prompt) => (
            <li key={prompt} className="flex items-start gap-2.5 px-3.5 py-3 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <span className="flex-1 font-sans text-[14px] leading-[21px] text-ink">&ldquo;{prompt}&rdquo;</span>
              <CopyButton value={prompt} label={t.copy} copiedLabel={t.copied} iconOnly />
            </li>
          ))}
        </ul>
      </Band>

      <Band id="questions" eyebrow={t.faqEyebrow} title={t.faqTitle} alt>
        <FaqAccordion items={faq} />
        <p className="flex flex-wrap gap-x-5 gap-y-1.5 pt-2 font-sans text-[13.5px] text-ink-soft">
          {[
            { href: '/automate', label: t.linkIndex },
            { href: '/socials', label: t.linkSocials },
            { href: '/docs/mcp', label: t.linkDocs },
          ].map((lnk) => (
            <Link key={lnk.href} href={lnk.href} className="underline decoration-rule underline-offset-4 hover:text-ink">
              {lnk.label}
            </Link>
          ))}
        </p>
      </Band>

      <LandingFooter
        cta={{
          title: t.ctaTitle,
          description: t.ctaBody,
          action: (
            <a href="#assistants" className={raisedButtonClass('primary', 'lg', 'self-start md:self-end')}>
              {t.pickAssistant}
              <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
            </a>
          ),
        }}
      />

      <StructuredData
        data={[
          faqStructuredData(faq),
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.crumb, url: `${siteConfig.url}${localePath}/automate` },
            { name: t.h1, url: `${siteConfig.url}${localePath}/automate/whatsapp` },
          ]),
        ]}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page-local pieces                                                           */
/* -------------------------------------------------------------------------- */

type Labels = (typeof LABELS)['en'] | (typeof LABELS)['es']

function Band({
  id,
  eyebrow,
  title,
  sub,
  alt,
  children,
}: {
  id?: string
  eyebrow: string
  title: string
  sub?: string
  alt?: boolean
  children: React.ReactNode
}) {
  return (
    <section id={id} className={cn('border-t border-rule scroll-mt-20', alt ? 'bg-band' : 'bg-paper')}>
      <div className={cn(GUTTER, 'flex flex-col gap-7 py-14 md:py-[72px]')}>
        <div className="flex flex-col gap-2.5">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] uppercase text-[#8C857D]">{eyebrow}</span>
          <h2 className="font-ibm-plex text-[28px] md:text-[34px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">{title}</h2>
          {sub ? <p className="max-w-[760px] font-sans text-[16px] leading-[25px] text-ink-soft">{sub}</p> : null}
        </div>
        {children}
      </div>
    </section>
  )
}

/**
 * One WhatsApp chat, drawn the way the other chat proofs are since #1843: the
 * ask, the tool call, the draft as text and the links into Antwork. Drawn, not
 * recorded; it names no assistant because the exchange is the same in all
 * three.
 */
function WhatsAppProof({ t }: { t: Labels }) {
  return (
    <ChatWindow host="WhatsApp">
      <UserTurn>{t.proof.ask}</UserTurn>
      <ToolChip>antwork · create_post</ToolChip>
      <ReplyText>{t.proof.reply}</ReplyText>
      <DraftQuote label={t.proof.label}>{t.proof.draft}</DraftQuote>
      <ReplyText>{t.proof.media}</ReplyText>
      <AntworkLinks links={t.proof.links} />
      <UserTurn>{t.proof.confirm}</UserTurn>
      <ToolChip>antwork · schedule_post</ToolChip>
      <ReplyText>{t.proof.done}</ReplyText>
    </ChatWindow>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static copy                                                          */
/* -------------------------------------------------------------------------- */

type RouteCopy = { tag: string; who: string; steps: string[] }

// This cluster keeps its strings local, like the hubs and leaves: every one is
// written around assistant names only this route knows.
const LABELS = {
  en: {
    metaTitle: 'Post to Instagram, TikTok and LinkedIn from WhatsApp | Antwork',
    metaDescription:
      'Draft, schedule and publish social posts from a WhatsApp chat: connect Antwork to Meta Muse, OpenClaw or Hermes Agent, the AI assistants that live in WhatsApp.',
    crumb: 'Automate',
    contextNote: 'Three assistants, one connector',
    heroEyebrow: 'Antwork in WhatsApp',
    h1: 'Post to social media from WhatsApp',
    lede:
      'WhatsApp cannot post to Instagram or LinkedIn on its own. Three AI assistants that live in WhatsApp can, once you connect them to Antwork: text one, and it drafts, schedules and publishes to your accounts.',
    fine: 'Free for 2 social accounts. No card, no API key.',
    pickAssistant: 'Pick your assistant',
    compareLink: 'Compare the three',
    shortAnswer: 'Short answer',
    shortQuestion: 'Can I post to social media from WhatsApp?',
    yesLine: 'Yes, through an AI assistant you chat with in WhatsApp.',
    answer: (n: number) =>
      `Antwork has no WhatsApp number of its own. Instead, it is an MCP server that AI assistants connect to, and three of them answer you in WhatsApp: Meta Muse, OpenClaw and Hermes Agent. Connect one to Antwork once, and from then on a WhatsApp message is enough to draft, schedule or publish to any of the ${n} networks Antwork supports, with each post written for its own account.`,
    facts: [
      { title: 'You chat, the assistant posts', body: 'Your assistant reads your recent posts, writes the draft and sends it through Antwork.' },
      { title: 'Every network, one connector', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest and Bluesky.' },
      { title: 'Nothing goes out unasked', body: 'Drafts stay drafts. Scheduling or publishing is a separate step you ask for.' },
    ],
    routesEyebrow: 'The assistants',
    routesTitle: 'Three ways to reach Antwork from WhatsApp',
    routesSub:
      'Muse needs no install. OpenClaw and Hermes Agent run on your own computer or server and link to WhatsApp like WhatsApp Web does.',
    routes: {
      muse: {
        tag: 'Easiest',
        who: "Meta's own assistant, in WhatsApp, the app and the web. Available in the US and Canada so far.",
        steps: [
          'In your Muse chat on WhatsApp, send "Add my Antwork connector:" followed by the URL below.',
          'Open the sign-in link Muse sends back and approve Antwork.',
          'Ask Muse to connect your accounts, then ask for a post.',
        ],
      },
      openclaw: {
        tag: 'Self-hosted',
        who: 'An open-source agent you run yourself. Its gateway holds your WhatsApp session, and the agent behind it reaches Antwork.',
        steps: [
          'Run the command below on the machine OpenClaw runs on and approve Antwork in the browser.',
          'Run openclaw plugins install @openclaw/whatsapp, then openclaw channels login --channel whatsapp, and scan the QR code from WhatsApp, Linked devices.',
          'Start openclaw gateway and message it from WhatsApp.',
        ],
      },
      hermes: {
        tag: 'Self-hosted',
        who: "Nous Research's open-source agent. Its messaging gateway answers in WhatsApp with the same tools as the terminal.",
        steps: [
          'Run the command below and approve Antwork in the browser. The gateway never opens one, so do this in a terminal first.',
          'Run hermes whatsapp, choose bot or self-chat mode and scan the QR code.',
          'Start hermes gateway and message it from WhatsApp.',
        ],
      },
    } satisfies Record<Route, RouteCopy>,
    fullGuide: (name: string) => `Full ${name} guide`,
    copy: 'Copy',
    copied: 'Copied',
    compareEyebrow: 'Side by side',
    compareTitle: 'Which one to pick',
    compareRows: [
      ['Runs on', "Meta's cloud", 'Your computer or server', 'Your computer or server'],
      ['You install', 'Nothing', 'OpenClaw and its WhatsApp plugin', 'Hermes Agent (Node.js 18+ for WhatsApp)'],
      ['WhatsApp link', "Muse's own WhatsApp chat", 'Linked device, by QR code', 'Linked device, by QR code'],
      ['Number', 'Your own', 'A separate number recommended', 'A dedicated number recommended for bot mode'],
      ['Available', 'US and Canada', 'Anywhere', 'Anywhere'],
    ] as string[][],
    bridgeNote:
      "OpenClaw and Hermes Agent link to WhatsApp the way WhatsApp Web does, not through Meta's Business API. Hermes' own docs call that unofficial, with a small risk of account restrictions, and recommend a dedicated number. Muse is Meta's own assistant, so it has no such caveat.",
    promptsEyebrow: 'What to send',
    promptsTitle: 'Things to text your assistant',
    promptsSub: 'Plain messages. Your assistant picks the Antwork tools.',
    prompts: [
      'Write an Instagram post about our new autumn menu and schedule it for Friday at 7pm.',
      'Turn this into a LinkedIn post and an X post, each in my usual voice.',
      'What is scheduled for this week?',
      'Which of my posts did best last month, and why?',
      'The Instagram post failed. Try it again.',
      'Move tomorrow\'s TikTok to Sunday evening.',
    ],
    faqEyebrow: 'Questions',
    faqTitle: 'Posting from WhatsApp, answered',
    faq: (n: number) => [
      {
        question: 'Is there an Antwork WhatsApp number I can message?',
        answer:
          'No. You message your assistant, and your assistant talks to Antwork. That keeps the writing with the AI you already use and the publishing with Antwork.',
      },
      {
        question: 'Which networks can I post to from WhatsApp?',
        answer: `All ${n} that Antwork supports: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest and Bluesky.`,
      },
      {
        question: 'How do photos and videos get onto the post?',
        answer:
          'Every draft comes back with a link to it in Antwork, including one that opens the media picker. Instagram, TikTok, YouTube and Pinterest need an image or video before they can publish.',
      },
      {
        question: 'Will it post anything without asking me?',
        answer:
          "Drafting never publishes. Antwork's tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for. TikTok also asks for its privacy and interaction settings on every post.",
      },
      {
        question: 'Do I need an API key?',
        answer:
          "No. Each assistant registers itself with Antwork and you sign in on Antwork's own consent page. You can revoke it any time from Settings, then Connected apps, in Antwork.",
      },
      {
        question: 'What does it cost?',
        answer: 'Antwork is free for 2 social accounts, with no card. Each assistant has its own terms.',
      },
    ],
    linkIndex: 'Every AI app that works with Antwork',
    linkSocials: 'Posting rules per network',
    linkDocs: 'MCP server docs',
    ctaTitle: 'Text your first post',
    ctaBody: 'Connect one assistant to Antwork once, then post from any WhatsApp chat with it.',
    proof: {
      ask: 'Post on Instagram about the new autumn menu. Friday at 7pm.',
      reply: 'Here is a draft in the voice of your recent posts:',
      label: 'Instagram · Fri 19:00',
      draft: 'Autumn is on the menu 🍂 Roasted squash soup, wild mushroom risotto and our first chestnut tart. From Friday.',
      media: 'Instagram needs a photo. Add one here, then tell me to schedule it.',
      links: ['Open the draft in Antwork', 'Add the photo'],
      confirm: 'Done, schedule it',
      done: 'Scheduled for Friday at 19:00.',
    },
  },
  es: {
    metaTitle: 'Publica en Instagram, TikTok y LinkedIn desde WhatsApp | Antwork',
    metaDescription:
      'Redacta, programa y publica en redes sociales desde un chat de WhatsApp: conecta Antwork a Meta Muse, OpenClaw o Hermes Agent, los asistentes de IA que viven en WhatsApp.',
    crumb: 'Automatiza',
    contextNote: 'Tres asistentes, un conector',
    heroEyebrow: 'Antwork en WhatsApp',
    h1: 'Publica en redes sociales desde WhatsApp',
    lede:
      'WhatsApp no puede publicar en Instagram ni en LinkedIn por sí solo. Tres asistentes de IA que viven en WhatsApp sí pueden, en cuanto los conectas a Antwork: les escribes y redactan, programan y publican en tus cuentas.',
    fine: 'Gratis para 2 cuentas sociales. Sin tarjeta y sin clave de API.',
    pickAssistant: 'Elige tu asistente',
    compareLink: 'Compara los tres',
    shortAnswer: 'Respuesta corta',
    shortQuestion: '¿Puedo publicar en redes sociales desde WhatsApp?',
    yesLine: 'Sí, a través de un asistente de IA con el que hablas en WhatsApp.',
    answer: (n: number) =>
      `Antwork no tiene un número de WhatsApp propio. Es un servidor MCP al que se conectan los asistentes de IA, y tres de ellos te responden en WhatsApp: Meta Muse, OpenClaw y Hermes Agent. Conecta uno a Antwork una vez y, a partir de ahí, basta un mensaje de WhatsApp para redactar, programar o publicar en cualquiera de las ${n} redes que admite Antwork, con cada publicación escrita para su propia cuenta.`,
    facts: [
      { title: 'Tú escribes, el asistente publica', body: 'Tu asistente lee tus publicaciones recientes, escribe el borrador y lo envía a través de Antwork.' },
      { title: 'Todas las redes, un conector', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest y Bluesky.' },
      { title: 'Nada sale sin que lo pidas', body: 'Los borradores se quedan como borradores. Programar o publicar es un paso aparte que tú pides.' },
    ],
    routesEyebrow: 'Los asistentes',
    routesTitle: 'Tres formas de llegar a Antwork desde WhatsApp',
    routesSub:
      'Muse no necesita instalación. OpenClaw y Hermes Agent se ejecutan en tu propio ordenador o servidor y se vinculan a WhatsApp como lo hace WhatsApp Web.',
    routes: {
      muse: {
        tag: 'La más fácil',
        who: 'El asistente de Meta, en WhatsApp, la app y la web. Por ahora disponible en Estados Unidos y Canadá.',
        steps: [
          'En tu chat de Muse en WhatsApp, envía "Add my Antwork connector:" seguido de la URL de abajo.',
          'Abre el enlace de inicio de sesión que te envía Muse y aprueba Antwork.',
          'Pide a Muse que conecte tus cuentas y después pídele una publicación.',
        ],
      },
      openclaw: {
        tag: 'Autoalojado',
        who: 'Un agente de código abierto que ejecutas tú. Su gateway guarda tu sesión de WhatsApp, y el agente que hay detrás llega a Antwork.',
        steps: [
          'Ejecuta el comando de abajo en la máquina donde corre OpenClaw y aprueba Antwork en el navegador.',
          'Ejecuta openclaw plugins install @openclaw/whatsapp, después openclaw channels login --channel whatsapp, y escanea el código QR desde WhatsApp, Dispositivos vinculados.',
          'Arranca openclaw gateway y escríbele desde WhatsApp.',
        ],
      },
      hermes: {
        tag: 'Autoalojado',
        who: 'El agente de código abierto de Nous Research. Su gateway de mensajería responde en WhatsApp con las mismas herramientas que la terminal.',
        steps: [
          'Ejecuta el comando de abajo y aprueba Antwork en el navegador. El gateway nunca abre uno, así que hazlo antes en una terminal.',
          'Ejecuta hermes whatsapp, elige el modo bot o autochat y escanea el código QR.',
          'Arranca hermes gateway y escríbele desde WhatsApp.',
        ],
      },
    } satisfies Record<Route, RouteCopy>,
    fullGuide: (name: string) => `Guía completa de ${name}`,
    copy: 'Copiar',
    copied: 'Copiado',
    compareEyebrow: 'Lado a lado',
    compareTitle: 'Cuál elegir',
    compareRows: [
      ['Se ejecuta en', 'La nube de Meta', 'Tu ordenador o servidor', 'Tu ordenador o servidor'],
      ['Instalas', 'Nada', 'OpenClaw y su plugin de WhatsApp', 'Hermes Agent (Node.js 18+ para WhatsApp)'],
      ['Vínculo con WhatsApp', 'El chat de Muse en WhatsApp', 'Dispositivo vinculado, por código QR', 'Dispositivo vinculado, por código QR'],
      ['Número', 'El tuyo', 'Se recomienda un número aparte', 'Se recomienda un número dedicado en modo bot'],
      ['Disponible', 'Estados Unidos y Canadá', 'En cualquier sitio', 'En cualquier sitio'],
    ] as string[][],
    bridgeNote:
      'OpenClaw y Hermes Agent se vinculan a WhatsApp como lo hace WhatsApp Web, no a través de la Business API de Meta. La propia documentación de Hermes lo llama no oficial, con un pequeño riesgo de restricciones en la cuenta, y recomienda un número dedicado. Muse es el asistente de Meta, así que no tiene esa salvedad.',
    promptsEyebrow: 'Qué enviar',
    promptsTitle: 'Mensajes para tu asistente',
    promptsSub: 'Mensajes normales. Tu asistente elige las herramientas de Antwork.',
    prompts: [
      'Escribe una publicación de Instagram sobre nuestro nuevo menú de otoño y prográmala para el viernes a las 19:00.',
      'Convierte esto en una publicación de LinkedIn y otra de X, cada una con mi tono de siempre.',
      '¿Qué hay programado esta semana?',
      '¿Cuál de mis publicaciones funcionó mejor el mes pasado, y por qué?',
      'La publicación de Instagram ha fallado. Vuelve a intentarlo.',
      'Pasa el TikTok de mañana al domingo por la tarde.',
    ],
    faqEyebrow: 'Preguntas',
    faqTitle: 'Publicar desde WhatsApp, resuelto',
    faq: (n: number) => [
      {
        question: '¿Hay un número de WhatsApp de Antwork al que pueda escribir?',
        answer:
          'No. Escribes a tu asistente y tu asistente habla con Antwork. Así la redacción se queda en la IA que ya usas y la publicación en Antwork.',
      },
      {
        question: '¿En qué redes puedo publicar desde WhatsApp?',
        answer: `En las ${n} que admite Antwork: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest y Bluesky.`,
      },
      {
        question: '¿Cómo llegan las fotos y los vídeos a la publicación?',
        answer:
          'Cada borrador vuelve con un enlace a él en Antwork, incluido uno que abre el selector de archivos. Instagram, TikTok, YouTube y Pinterest necesitan una imagen o un vídeo para poder publicar.',
      },
      {
        question: '¿Publicará algo sin preguntarme?',
        answer:
          'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides. TikTok además pregunta sus ajustes de privacidad e interacción en cada publicación.',
      },
      {
        question: '¿Necesito una clave de API?',
        answer:
          'No. Cada asistente se registra en Antwork y tú inicias sesión en la propia página de consentimiento de Antwork. Puedes revocarlo cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
      },
      {
        question: '¿Cuánto cuesta?',
        answer: 'Antwork es gratis para 2 cuentas sociales, sin tarjeta. Cada asistente tiene sus propias condiciones.',
      },
    ],
    linkIndex: 'Todas las apps de IA que funcionan con Antwork',
    linkSocials: 'Reglas de publicación por red',
    linkDocs: 'Documentación del servidor MCP',
    ctaTitle: 'Envía tu primera publicación por WhatsApp',
    ctaBody: 'Conecta un asistente a Antwork una vez y publica desde cualquier chat de WhatsApp con él.',
    proof: {
      ask: 'Publica en Instagram sobre el nuevo menú de otoño. El viernes a las 19:00.',
      reply: 'Aquí tienes un borrador con el tono de tus publicaciones recientes:',
      label: 'Instagram · Vie 19:00',
      draft: 'El otoño ya está en la carta 🍂 Crema de calabaza asada, risotto de setas y nuestra primera tarta de castañas. Desde el viernes.',
      media: 'Instagram necesita una foto. Añádela aquí y dime que la programe.',
      links: ['Abrir el borrador en Antwork', 'Añadir la foto'],
      confirm: 'Hecho, prográmala',
      done: 'Programada para el viernes a las 19:00.',
    },
  },
}
