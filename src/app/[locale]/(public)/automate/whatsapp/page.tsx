import React from 'react'
import { DotFieldHero, SplitTitle } from '@/components/automate/dot-field-hero'
import { HERO_BUTTON_EXTRA } from '@/components/automate/hero-button'
import { networkAccent } from '@/lib/automate-accent'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, ArrowUpRight, Check, LayoutGrid, MessageCircle, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { generatePageMetadata, breadcrumbStructuredData, faqStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { ContextBar, GUTTER, Mark } from '@/components/automate/automate-chrome'
import { AntworkLinks, ChatWindow, DraftQuote, ReplyText, ToolChip, UserTurn } from '@/components/automate/chat-proof'
import { CopyButton } from '@/components/docs/copy-button'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { getClientFacts, getClientMark, type AutomationLocale } from '@/lib/automation-pages'
import { ANTWORK_MCP_URL, type McpClientId } from '@/lib/mcp-install'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';
import { PLANS } from '@/lib/billing/entitlements'

export const revalidate = 3600

/**
 * `/automate/whatsapp` — Antwork from a WhatsApp chat.
 *
 * WhatsApp is not an AI client, so this is not a `/automate/<client>` hub: it
 * routes to the assistants that live in WhatsApp and can use Antwork, and says
 * what each costs you in setup. Three take Antwork's MCP server; Instinct has
 * no connector and drives Antwork's web app in its own browser instead. Antwork
 * has no WhatsApp number of its own; nothing here implies one.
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
 *   - Instinct: run end to end by us from WhatsApp on 2026-10-24. It said it
 *     cannot register an MCP server, signed in to antwork.io in its browser
 *     with an email sign-in link pasted into the chat unopened, then read the
 *     account's posts, saved drafts on two accounts and attached media. Private
 *     beta (waitlist or invite), per its own replies and instinct.com.
 *
 * The WhatsApp mark is simple-icons' glyph (simple-icons@13.21.0) in
 * WhatsApp green, at public/whatsapp-logo.svg.
 */

/** The assistants that reach Antwork over its MCP server, each with a hub. */
const CONNECTOR_ROUTES = ['muse', 'openclaw', 'hermes'] as const satisfies readonly McpClientId[]
type Route = (typeof CONNECTOR_ROUTES)[number] | 'instinct'

const WHATSAPP_MARK = { src: '/whatsapp-logo.svg', invert: false }
const INSTINCT_URL = 'https://instinct.com'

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
  const platformCount = PUBLIC_PLATFORMS.length

  const routes: {
    id: Route
    name: string
    mark: ReturnType<typeof getClientMark>
    /** The URL or command step 1 needs, with Copy; none for Instinct. */
    value: string | null
    href: string
    external: boolean
    copy: RouteCopy
  }[] = [
    ...CONNECTOR_ROUTES.map((id) => {
      const facts = getClientFacts(id)
      return {
        id,
        name: facts.name,
        mark: getClientMark(id),
        // Muse takes the URL; the two self-hosted agents take a command.
        value: id === 'muse' ? ANTWORK_MCP_URL : facts.install,
        href: `/automate/${id}`,
        external: false,
        copy: t.routes[id],
      }
    }),
    // No hub and no connector: it uses the web app, so its card has no value
    // to copy and links out to Instinct itself.
    { id: 'instinct', name: 'Instinct', mark: null, value: null, href: INSTINCT_URL, external: true, copy: t.routes.instinct },
  ]
  const faq = t.faq(platformCount)

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <DotFieldHero
        accent={networkAccent('whatsapp')}
        title={<SplitTitle text={t.h1} marks={[{ name: 'WhatsApp', mark: WHATSAPP_MARK }]} />}
        lede={t.lede}
        action={
          <a href="#assistants" className={raisedButtonClass('primary', 'lg', HERO_BUTTON_EXTRA)}>
            {t.pickAssistant}
            <ArrowRight aria-hidden="true" className="w-[18px] h-[18px]" strokeWidth={2.5} />
          </a>
        }
        caption={t.fine}
        chips={t.dotFieldChips}
      />

      <ContextBar crumbs={[{ label: t.crumb, href: '/automate' }, { label: 'WhatsApp' }]} note={t.contextNote} />

      {/* The proof that sat beside the old hero, now right under it. */}
      <Band eyebrow={t.proofEyebrow} title={t.proofTitle}>
        <div className="w-full max-w-[640px]">
          <WhatsAppProof t={t} />
        </div>
      </Band>

      {/* The extractable answer: it names the routes and the protocol,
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
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
              {r.value ? (
                <span className="flex items-center gap-2 pl-3 pr-2 py-2 bg-band border border-rule rounded-[4px]">
                  <span className="flex-1 min-w-0 break-all font-mono text-[11.5px] leading-[17px] text-ink">{r.value}</span>
                  <CopyButton value={r.value} label={t.copy} copiedLabel={t.copied} iconOnly />
                </span>
              ) : null}
              {r.copy.note ? (
                <p className="flex items-start gap-2 font-sans text-[13px] leading-[20px] text-ink-soft">
                  <TriangleAlert aria-hidden="true" className="w-[15px] h-[15px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
                  {r.copy.note}
                </p>
              ) : null}
              {r.external ? (
                <a
                  href={r.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-auto inline-flex items-center gap-1.5 font-sans text-[13.5px] font-semibold text-flame hover:text-ink transition-colors"
                >
                  {t.visit(r.name)}
                  <ArrowUpRight aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2.5} />
                </a>
              ) : (
                <Link
                  href={r.href as never}
                  className="mt-auto inline-flex items-center gap-1.5 font-sans text-[13.5px] font-semibold text-flame hover:text-ink transition-colors"
                >
                  {t.fullGuide(r.name)}
                  <ArrowRight aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2.5} />
                </Link>
              )}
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
          <table className="w-full min-w-[860px] border-separate border-spacing-0 border-[1.5px] border-ink rounded-[6px] overflow-hidden bg-paper text-left">
            <thead>
              <tr>
                <th className="w-[170px] bg-ink px-[18px] py-3.5" />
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
            { href: '/automate/telegram', label: t.linkTelegram },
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

type RouteCopy = { tag: string; who: string; steps: string[]; note?: string }

// This cluster keeps its strings local, like the hubs and leaves: every one is
// written around assistant names only this route knows.
const LABELS = {
  en: {
    metaTitle: 'Post to Instagram, TikTok and LinkedIn from WhatsApp | Antwork',
    metaDescription:
      'Draft, schedule and publish social posts from a WhatsApp chat with Meta Muse, OpenClaw, Hermes Agent or Instinct, the AI assistants that live in WhatsApp.',
    crumb: 'Automate',
    contextNote: 'Four assistants, one account',
    heroEyebrow: 'Antwork in WhatsApp',
    h1: 'Post to social media from WhatsApp',
    proofEyebrow: 'In WhatsApp',
    proofTitle: 'What a message to your assistant does',
    dotFieldChips: ['Four assistants in WhatsApp', 'No API key', 'You approve every post'],
    lede:
      'WhatsApp cannot post to Instagram or LinkedIn on its own. Four AI assistants that live in WhatsApp can, through Antwork: text one, and it drafts, schedules and publishes to your accounts.',
    fine: `Free for ${PLANS.free.accounts} social accounts. No card, no API key.`,
    pickAssistant: 'Pick your assistant',
    compareLink: 'Compare them',
    shortAnswer: 'Short answer',
    shortQuestion: 'Can I post to social media from WhatsApp?',
    yesLine: 'Yes, through an AI assistant you chat with in WhatsApp.',
    answer: (n: number) =>
      `Antwork has no WhatsApp number of its own. Instead, AI assistants that answer you in WhatsApp use it for you. Meta Muse, OpenClaw and Hermes Agent connect to Antwork's MCP server; Instinct signs in to Antwork's web app in its own browser. Set one up once, and from then on a WhatsApp message is enough to draft, schedule or publish to any of the ${n} networks Antwork supports, with each post written for its own account.`,
    facts: [
      { title: 'You chat, the assistant posts', body: 'Your assistant reads your recent posts, writes the draft and sends it through Antwork.' },
      { title: 'Every network, one Antwork account', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, Telegram channels and Google Business Profile locations.' },
      { title: 'Nothing goes out unasked', body: 'Drafts stay drafts. Scheduling or publishing is a separate step you ask for.' },
    ],
    routesEyebrow: 'The assistants',
    routesTitle: 'Four ways to reach Antwork from WhatsApp',
    routesSub:
      'Muse and Instinct need no install. OpenClaw and Hermes Agent run on your own computer or server and link to WhatsApp like WhatsApp Web does.',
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
      instinct: {
        tag: 'Uses the web app',
        who: 'A personal assistant you text in WhatsApp. It has no connector for Antwork, so it signs in to antwork.io in its own browser and works the app like you would. Private beta, by invite.',
        steps: [
          'Text Instinct: "Sign in to antwork.io with" and your email.',
          'When the sign-in email arrives, copy the link and paste it into the chat without opening it. It works once.',
          'Ask for a post. It drafts in the Antwork composer and saves it as a draft.',
        ],
        note: 'That link signs Instinct in as you, with everything your account can do, until the session ends. Slower than a connector: it clicks through the app.',
      },
    } satisfies Record<Route, RouteCopy>,
    fullGuide: (name: string) => `Full ${name} guide`,
    visit: (name: string) => `Visit ${name}`,
    copy: 'Copy',
    copied: 'Copied',
    compareEyebrow: 'Side by side',
    compareTitle: 'Which one to pick',
    compareRows: [
      ['Reaches Antwork', 'Connector (MCP)', 'Connector (MCP)', 'Connector (MCP)', 'The web app, in its browser'],
      ['Runs on', "Meta's cloud", 'Your computer or server', 'Your computer or server', "Instinct's cloud"],
      ['You install', 'Nothing', 'OpenClaw and its WhatsApp plugin', 'Hermes Agent (Node.js 18+ for WhatsApp)', 'Nothing'],
      ['WhatsApp link', "Muse's own WhatsApp chat", 'Linked device, by QR code', 'Linked device, by QR code', "Instinct's own WhatsApp chat"],
      ['Number', 'Your own', 'A separate number recommended', 'A dedicated number recommended for bot mode', 'Your own'],
      ['Available', 'US and Canada', 'Anywhere', 'Anywhere', 'Private beta, by invite'],
    ] as string[][],
    bridgeNote:
      "OpenClaw and Hermes Agent link to WhatsApp the way WhatsApp Web does, not through Meta's Business API. Hermes' own docs call that unofficial, with a small risk of account restrictions, and recommend a dedicated number. Muse and Instinct have their own WhatsApp chats, so they have no such caveat.",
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
        question: 'Why does Instinct need a sign-in link?',
        answer:
          "Instinct cannot add Antwork as a connector, so it uses Antwork's web app in its own browser, and that browser has to sign in. The link from Antwork's sign-in email does it once; open it yourself first and it is spent, so Instinct asks for a new one.",
      },
      {
        question: 'Which networks can I post to from WhatsApp?',
        answer: `All ${n} that Antwork supports: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, Telegram channels and Google Business Profile locations.`,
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
          "No. Muse, OpenClaw and Hermes Agent register themselves with Antwork and you sign in on Antwork's own consent page; you can revoke them any time from Settings, then Connected apps, in Antwork. Instinct signs in with an email link instead.",
      },
      {
        question: 'What does it cost?',
        answer: `Antwork’s Free plan covers ${PLANS.free.accounts} social accounts and ${PLANS.free.postsPerMonth} posts a month, with no card. Each assistant has its own terms.`,
      },
    ],
    linkTelegram: 'Post from Telegram',
    linkIndex: 'Every AI app that works with Antwork',
    linkSocials: 'Posting rules per network',
    linkDocs: 'MCP server docs',
    ctaTitle: 'Text your first post',
    ctaBody: 'Set up one assistant with Antwork once, then post from any WhatsApp chat with it.',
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
      'Redacta, programa y publica en redes sociales desde un chat de WhatsApp con Meta Muse, OpenClaw, Hermes Agent o Instinct, los asistentes de IA que viven en WhatsApp.',
    crumb: 'Automatiza',
    contextNote: 'Cuatro asistentes, una cuenta',
    heroEyebrow: 'Antwork en WhatsApp',
    h1: 'Publica en redes sociales desde WhatsApp',
    proofEyebrow: 'En WhatsApp',
    proofTitle: 'Qué hace un mensaje a tu asistente',
    dotFieldChips: ['Cuatro asistentes en WhatsApp', 'Sin clave de API', 'Apruebas cada publicación'],
    lede:
      'WhatsApp no puede publicar en Instagram ni en LinkedIn por sí solo. Cuatro asistentes de IA que viven en WhatsApp sí pueden, a través de Antwork: les escribes y redactan, programan y publican en tus cuentas.',
    fine: `Gratis para ${PLANS.free.accounts} cuentas sociales. Sin tarjeta y sin clave de API.`,
    pickAssistant: 'Elige tu asistente',
    compareLink: 'Compáralos',
    shortAnswer: 'Respuesta corta',
    shortQuestion: '¿Puedo publicar en redes sociales desde WhatsApp?',
    yesLine: 'Sí, a través de un asistente de IA con el que hablas en WhatsApp.',
    answer: (n: number) =>
      `Antwork no tiene un número de WhatsApp propio. Son los asistentes de IA que te responden en WhatsApp los que lo usan por ti. Meta Muse, OpenClaw y Hermes Agent se conectan al servidor MCP de Antwork; Instinct inicia sesión en la app web de Antwork desde su propio navegador. Configura uno una vez y, a partir de ahí, basta un mensaje de WhatsApp para redactar, programar o publicar en cualquiera de las ${n} redes que admite Antwork, con cada publicación escrita para su propia cuenta.`,
    facts: [
      { title: 'Tú escribes, el asistente publica', body: 'Tu asistente lee tus publicaciones recientes, escribe el borrador y lo envía a través de Antwork.' },
      { title: 'Todas las redes, una cuenta de Antwork', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, canales de Telegram y ubicaciones de Google Business Profile.' },
      { title: 'Nada sale sin que lo pidas', body: 'Los borradores se quedan como borradores. Programar o publicar es un paso aparte que tú pides.' },
    ],
    routesEyebrow: 'Los asistentes',
    routesTitle: 'Cuatro formas de llegar a Antwork desde WhatsApp',
    routesSub:
      'Muse e Instinct no necesitan instalación. OpenClaw y Hermes Agent se ejecutan en tu propio ordenador o servidor y se vinculan a WhatsApp como lo hace WhatsApp Web.',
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
      instinct: {
        tag: 'Usa la app web',
        who: 'Un asistente personal al que escribes por WhatsApp. No tiene conector para Antwork, así que inicia sesión en antwork.io desde su propio navegador y usa la app como lo harías tú. Beta privada, por invitación.',
        steps: [
          'Escribe a Instinct: "Inicia sesión en antwork.io con" y tu email.',
          'Cuando llegue el email de inicio de sesión, copia el enlace y pégalo en el chat sin abrirlo. Solo funciona una vez.',
          'Pídele una publicación. La redacta en el editor de Antwork y la guarda como borrador.',
        ],
        note: 'Ese enlace inicia la sesión de Instinct como tú, con todo lo que puede hacer tu cuenta, hasta que la sesión termine. Más lento que un conector: va haciendo clic por la app.',
      },
    } satisfies Record<Route, RouteCopy>,
    fullGuide: (name: string) => `Guía completa de ${name}`,
    visit: (name: string) => `Visitar ${name}`,
    copy: 'Copiar',
    copied: 'Copiado',
    compareEyebrow: 'Lado a lado',
    compareTitle: 'Cuál elegir',
    compareRows: [
      ['Llega a Antwork', 'Conector (MCP)', 'Conector (MCP)', 'Conector (MCP)', 'La app web, en su navegador'],
      ['Se ejecuta en', 'La nube de Meta', 'Tu ordenador o servidor', 'Tu ordenador o servidor', 'La nube de Instinct'],
      ['Instalas', 'Nada', 'OpenClaw y su plugin de WhatsApp', 'Hermes Agent (Node.js 18+ para WhatsApp)', 'Nada'],
      ['Vínculo con WhatsApp', 'El chat de Muse en WhatsApp', 'Dispositivo vinculado, por código QR', 'Dispositivo vinculado, por código QR', 'El chat de Instinct en WhatsApp'],
      ['Número', 'El tuyo', 'Se recomienda un número aparte', 'Se recomienda un número dedicado en modo bot', 'El tuyo'],
      ['Disponible', 'Estados Unidos y Canadá', 'En cualquier sitio', 'En cualquier sitio', 'Beta privada, por invitación'],
    ] as string[][],
    bridgeNote:
      'OpenClaw y Hermes Agent se vinculan a WhatsApp como lo hace WhatsApp Web, no a través de la Business API de Meta. La propia documentación de Hermes lo llama no oficial, con un pequeño riesgo de restricciones en la cuenta, y recomienda un número dedicado. Muse e Instinct tienen su propio chat de WhatsApp, así que no tienen esa salvedad.',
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
        question: '¿Por qué Instinct necesita un enlace de inicio de sesión?',
        answer:
          'Instinct no puede añadir Antwork como conector, así que usa la app web de Antwork en su propio navegador, y ese navegador tiene que iniciar sesión. El enlace del email de inicio de sesión de Antwork lo hace una vez; si lo abres tú antes, queda gastado e Instinct te pedirá uno nuevo.',
      },
      {
        question: '¿En qué redes puedo publicar desde WhatsApp?',
        answer: `En las ${n} que admite Antwork: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, canales de Telegram y ubicaciones de Google Business Profile.`,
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
          'No. Muse, OpenClaw y Hermes Agent se registran en Antwork y tú inicias sesión en la propia página de consentimiento de Antwork; puedes revocarlos cuando quieras desde Ajustes, luego Apps conectadas, en Antwork. Instinct inicia sesión con un enlace por email.',
      },
      {
        question: '¿Cuánto cuesta?',
        answer: `El plan Free de Antwork incluye ${PLANS.free.accounts} cuentas sociales y ${PLANS.free.postsPerMonth} publicaciones al mes, sin tarjeta. Cada asistente tiene sus propias condiciones.`,
      },
    ],
    linkTelegram: 'Publica desde Telegram',
    linkIndex: 'Todos los agentes de IA que funcionan con Antwork',
    linkSocials: 'Reglas de publicación por red',
    linkDocs: 'Documentación del servidor MCP',
    ctaTitle: 'Envía tu primera publicación por WhatsApp',
    ctaBody: 'Configura un asistente con Antwork una vez y publica desde cualquier chat de WhatsApp con él.',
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
