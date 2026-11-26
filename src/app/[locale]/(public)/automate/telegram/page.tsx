import React from 'react'
import { DotFieldHero, SplitTitle } from '@/components/automate/dot-field-hero'
import { HERO_BUTTON_EXTRA } from '@/components/automate/hero-button'
import { networkAccent } from '@/lib/automate-accent'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, BadgeCheck, Check, LayoutGrid, MessageCircle, ShieldCheck } from 'lucide-react'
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
import { type McpClientId } from '@/lib/mcp-install'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';
import { PLANS } from '@/lib/billing/entitlements'

export const revalidate = 3600

/**
 * `/automate/telegram` — Antwork from a Telegram chat.
 *
 * The sibling of `/automate/whatsapp`, and the same shape: Telegram is not an
 * AI client, so this routes to the assistants that answer in Telegram and take
 * Antwork's MCP server. The bot the reader chats with is their own, made with
 * @BotFather and run by their agent. Antwork's own bot is a different thing:
 * it only publishes, to Telegram channels connected in Connections
 * (src/lib/platforms/telegram), and has its own band (#channel) and FAQ entry.
 *
 * Sources, read 2026-10-24, and nothing claimed beyond them:
 *   - OpenClaw: docs.openclaw.ai/channels/telegram and /channels/telegram/setup.
 *     Bot DMs and groups via grammY; `openclaw channels add --channel telegram
 *     --token <bot-token>`, `openclaw gateway`, then the first DM is approved
 *     with `openclaw pairing approve telegram <CODE>` (codes expire in 1 hour).
 *   - Hermes Agent: hermes-agent.nousresearch.com docs, messaging/telegram.
 *     BotFather token plus your numeric user ID in TELEGRAM_ALLOWED_USERS
 *     (without it the gateway denies everyone), then `hermes gateway`. Its MCP
 *     docs say the gateway never opens a browser, so OAuth runs from a terminal.
 *   - No Grok-in-Telegram claim: the 2025 Telegram x xAI deal was disputed
 *     and nothing we found shows it shipped with connectors.
 *
 * The Telegram mark is simple-icons' glyph (simple-icons@13.21.0) in Telegram
 * blue, at public/telegram-logo.svg.
 */

const ROUTES = ['openclaw', 'hermes'] as const satisfies readonly McpClientId[]
type Route = (typeof ROUTES)[number]

const TELEGRAM_MARK = { src: '/telegram-logo.svg', invert: false }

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
    path: '/automate/telegram',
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

  const routes = ROUTES.map((id) => {
    const facts = getClientFacts(id)
    return { id, name: facts.name, mark: getClientMark(id), install: facts.install, copy: t.routes[id] }
  })
  const faq = t.faq(platformCount)

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <DotFieldHero
        accent={networkAccent('telegram')}
        title={<SplitTitle text={t.h1} marks={[{ name: 'Telegram', mark: TELEGRAM_MARK }]} />}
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

      <ContextBar crumbs={[{ label: t.crumb, href: '/automate' }, { label: 'Telegram' }]} note={t.contextNote} />

      {/* The proof that sat beside the old hero, now right under it. */}
      <Band eyebrow={t.proofEyebrow} title={t.proofTitle}>
        <div className="w-full max-w-[640px]">
          <TelegramProof t={t} />
        </div>
      </Band>

      {/* The extractable answer: it names the two routes and the protocol, so
          it survives being lifted into an AI answer away from the page. */}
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

      {/* Both routes start the same way, so the bot gets its own short band
          rather than a repeated first step in each card. */}
      <Band id="bot" eyebrow={t.botEyebrow} title={t.botTitle} sub={t.botSub}>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {t.botSteps.map((step, i) => (
            <li key={step.title} className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <span className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[12px] font-bold text-white">
                {i + 1}
              </span>
              <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{step.title}</span>
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{step.body}</span>
            </li>
          ))}
        </ol>
        <div className="flex items-start gap-3 px-[18px] py-3.5 bg-flame-tint border border-[#F2C9A8] rounded-[6px]">
          <BadgeCheck aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
          <p className="font-sans text-[14px] leading-[21px] text-ink">{t.officialNote}</p>
        </div>
      </Band>

      {/* The routing job: one card per agent, with its setup in three lines
          and the way into its full guide. */}
      <Band id="assistants" eyebrow={t.routesEyebrow} title={t.routesTitle} sub={t.routesSub} alt>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {routes.map((r) => (
            <li key={r.id} className="flex flex-col gap-4 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <span className="flex items-center gap-2.5">
                <Mark mark={r.mark} label={r.name} size="md" />
                <span className="font-ibm-plex text-[19px] font-bold text-ink">{r.name}</span>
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
              {/* The command step 1 runs, with Copy. */}
              <span className="flex items-center gap-2 pl-3 pr-2 py-2 bg-band border border-rule rounded-[4px]">
                <span className="flex-1 min-w-0 break-all font-mono text-[11.5px] leading-[17px] text-ink">{r.install}</span>
                <CopyButton value={r.install} label={t.copy} copiedLabel={t.copied} iconOnly />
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

      {/* The other half of Antwork and Telegram: publishing to a channel
          through Antwork's own bot, connected like any other account. */}
      <Band id="channel" eyebrow={t.channelEyebrow} title={t.channelTitle} sub={t.channelSub} alt>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {t.channelSteps.map((step, i) => (
            <li key={step.title} className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <span className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[12px] font-bold text-white">
                {i + 1}
              </span>
              <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{step.title}</span>
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{step.body}</span>
            </li>
          ))}
        </ol>
        {/* The disambiguation, both ways: /socials/telegram links back here. */}
        <p className="font-sans text-[14px] leading-[22px] text-ink-soft">
          {t.channelHubLine}{' '}
          <Link
            href={'/socials/telegram' as never}
            className="inline-flex items-center gap-1.5 font-semibold text-flame hover:text-ink transition-colors"
          >
            {t.channelHubLink}
            <ArrowRight aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2.5} />
          </Link>
        </p>
      </Band>

      <Band id="questions" eyebrow={t.faqEyebrow} title={t.faqTitle}>
        <FaqAccordion items={faq} />
        <p className="flex flex-wrap gap-x-5 gap-y-1.5 pt-2 font-sans text-[13.5px] text-ink-soft">
          {[
            { href: '/automate/whatsapp', label: t.linkWhatsApp },
            { href: '/automate', label: t.linkIndex },
            { href: '/socials', label: t.linkSocials },
            { href: '/docs/mcp', label: t.linkDocs },
            { href: '/docs/platforms#telegram', label: t.linkChannelRules },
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
            { name: t.h1, url: `${siteConfig.url}${localePath}/automate/telegram` },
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
 * One Telegram chat with the reader's own bot, drawn the way the other chat
 * proofs are since #1843: the ask, the tool call, the drafts as text and the
 * links into Antwork. Drawn, not recorded.
 */
function TelegramProof({ t }: { t: Labels }) {
  return (
    <ChatWindow host={t.proof.host}>
      <UserTurn>{t.proof.ask}</UserTurn>
      <ToolChip>antwork · create_post</ToolChip>
      <ReplyText>{t.proof.reply}</ReplyText>
      {t.proof.drafts.map(([label, text]) => (
        <DraftQuote key={label} label={label}>
          {text}
        </DraftQuote>
      ))}
      <AntworkLinks links={t.proof.links} />
      <UserTurn>{t.proof.confirm}</UserTurn>
      <ToolChip>antwork · publish_post</ToolChip>
      <ReplyText>{t.proof.done}</ReplyText>
    </ChatWindow>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static copy                                                          */
/* -------------------------------------------------------------------------- */

type RouteCopy = { who: string; steps: string[] }

// This cluster keeps its strings local, like the hubs and leaves: every one is
// written around assistant names only this route knows.
const LABELS = {
  en: {
    metaTitle: 'Post to Instagram, LinkedIn and X from Telegram | Antwork',
    metaDescription:
      'Draft, schedule and publish social posts from a Telegram chat: run OpenClaw or Hermes Agent behind your own Telegram bot and connect it to Antwork.',
    crumb: 'Automate',
    contextNote: 'Your bot, your agent, one connector',
    heroEyebrow: 'Antwork in Telegram',
    h1: 'Post to social media from Telegram',
    proofEyebrow: 'In Telegram',
    proofTitle: 'What a message to your bot does',
    dotFieldChips: ['OpenClaw or Hermes Agent', 'Your own Telegram bot', 'You approve every post'],
    lede:
      'Make a Telegram bot, put OpenClaw or Hermes Agent behind it, and connect the agent to Antwork. Then a message to your bot drafts, schedules and publishes to your social accounts.',
    fine: `Free for ${PLANS.free.accounts} social accounts. No card, no API key.`,
    pickAssistant: 'Pick your agent',
    botLink: 'Make the bot',
    shortAnswer: 'Short answer',
    shortQuestion: 'Can I post to social media from Telegram?',
    yesLine: 'Yes, through an AI agent that answers as your own Telegram bot.',
    answer: (n: number) =>
      `The bot you chat with is your own. You make it with @BotFather, and an AI agent you run, OpenClaw or Hermes Agent, answers through it. Connect that agent to Antwork's MCP server once, and from then on a Telegram message is enough to draft, schedule or publish to any of the ${n} networks Antwork supports, with each post written for its own account.`,
    facts: [
      { title: 'You chat, the agent posts', body: 'Your agent reads your recent posts, writes the draft and sends it through Antwork.' },
      { title: 'Every network, one connector', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, Telegram channels and Google Business Profile locations.' },
      { title: 'Nothing goes out unasked', body: 'Drafts stay drafts. Scheduling or publishing is a separate step you ask for.' },
    ],
    botEyebrow: 'First, the bot',
    botTitle: 'Make your Telegram bot',
    botSub: 'Both agents start here. It takes a minute, in Telegram itself.',
    botSteps: [
      { title: 'Open @BotFather', body: 'In Telegram, message @BotFather and send /newbot.' },
      { title: 'Name it', body: 'Pick a display name and a username that ends in "bot", like nighthawk_posts_bot.' },
      { title: 'Keep the token', body: 'BotFather replies with a token. Your agent needs it, and anyone who has it controls the bot, so keep it private.' },
    ],
    officialNote:
      'Telegram bots are an official Telegram feature, made with its own @BotFather. Unlike the WhatsApp setups, nothing links to your personal account as a second device.',
    routesEyebrow: 'The agents',
    routesTitle: 'Two agents that answer as your bot',
    routesSub: 'Both are open source and run on your own computer or server. Each only answers the people you allow.',
    routes: {
      openclaw: {
        who: 'An open-source agent you run yourself. Its gateway takes Telegram DMs and groups, and the agent behind it reaches Antwork.',
        steps: [
          'Run the command below on the machine OpenClaw runs on and approve Antwork in the browser.',
          'Run openclaw channels add --channel telegram --token followed by your bot token, then openclaw gateway.',
          'Message your bot, then run openclaw pairing approve telegram with the code from openclaw pairing list telegram. Codes last an hour.',
        ],
      },
      hermes: {
        who: "Nous Research's open-source agent. Its messaging gateway answers in Telegram with the same tools as the terminal.",
        steps: [
          'Run the command below and approve Antwork in the browser. The gateway never opens one, so do this in a terminal first.',
          'Run hermes gateway setup and choose Telegram, or put TELEGRAM_BOT_TOKEN and your numeric user ID in TELEGRAM_ALLOWED_USERS in ~/.hermes/.env.',
          'Start hermes gateway and message your bot. Without an allowed user, it answers no one.',
        ],
      },
    } satisfies Record<Route, RouteCopy>,
    fullGuide: (name: string) => `Full ${name} guide`,
    copy: 'Copy',
    copied: 'Copied',
    promptsEyebrow: 'What to send',
    promptsTitle: 'Things to text your bot',
    promptsSub: 'Plain messages. Your agent picks the Antwork tools.',
    prompts: [
      'Announce the new menu on Instagram, LinkedIn and X, each in my usual voice. Drafts only.',
      'Schedule the LinkedIn one for Tuesday at 9am.',
      'What is going out this week?',
      'Which of my posts did best last month, and why?',
      'The X post failed. Try it again.',
      'Turn this blog post into a LinkedIn post and a thread for X.',
    ],
    faqEyebrow: 'Questions',
    faqTitle: 'Posting from Telegram, answered',
    faq: (n: number) => [
      {
        question: 'Is there an Antwork Telegram bot I can message?',
        answer:
          "Not one you chat with. You make your own bot with @BotFather and your agent answers through it, which keeps the writing with the AI you run and the publishing with Antwork. Antwork's own bot does one thing: it publishes posts to a Telegram channel you connect.",
      },
      {
        question: 'Can other people message my bot and post to my accounts?',
        answer:
          'Not unless you let them. OpenClaw makes every new person pair first, and you approve the code. Hermes Agent only answers the user IDs in TELEGRAM_ALLOWED_USERS and denies everyone else.',
      },
      {
        question: 'Which networks can I post to from Telegram?',
        answer: `All ${n} that Antwork supports: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, Telegram channels and Google Business Profile locations.`,
      },
      {
        question: 'Can Antwork post to my Telegram channel?',
        answer:
          "Yes. Add Antwork's bot to the channel as an administrator with the Post messages right, then connect the channel from Connections in Antwork. From then on the channel is one more account your agent can draft, schedule and publish to. Groups work too: add the bot as a member. Personal chats cannot be connected.",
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
        question: 'What does it cost?',
        answer: `Antwork’s Free plan covers ${PLANS.free.accounts} social accounts and ${PLANS.free.postsPerMonth} posts a month, with no card. OpenClaw and Hermes Agent are open source; you run them on your own machine.`,
      },
    ],
    linkWhatsApp: 'Post from WhatsApp',
    linkIndex: 'Every AI app that works with Antwork',
    linkSocials: 'Posting rules per network',
    linkDocs: 'MCP server docs',
    linkChannelRules: 'Telegram channel posting rules',
    channelHubLine: 'This page is about running Antwork from a Telegram chat; posting to your Telegram channel has its own page, with the bot setup and the limits.',
    channelHubLink: 'Telegram channel scheduler',
    channelEyebrow: 'Your channel',
    channelTitle: 'Publish to a Telegram channel',
    channelSub:
      "Antwork can also post to a Telegram channel you run, through Antwork's own bot. The channel is then one more account in Antwork, for you or your agent to post to.",
    channelSteps: [
      { title: 'Add the bot', body: "In your channel's Administrators, add Antwork's bot and leave Post messages on. Connections names the bot." },
      { title: 'Connect the channel', body: "In Antwork, open Connections, choose Telegram and enter the channel's @username, or its numeric id for a private channel." },
      { title: 'Post to it', body: 'Draft, schedule and publish to the channel like any other account, from the web or from your agent.' },
    ],
    ctaTitle: 'Text your first post',
    ctaBody: 'Make the bot, connect your agent to Antwork once, then post from Telegram.',
    proof: {
      host: 'Telegram · your bot',
      ask: 'Announce the new menu on Instagram, LinkedIn and X. Drafts first.',
      reply: 'Three drafts, each in the voice of that account:',
      drafts: [
        ['Instagram', 'Autumn is on the menu 🍂 Squash soup, mushroom risotto and our first chestnut tart. From Friday.'],
        ['LinkedIn', 'New season, new menu. We rebuilt it around three local farms, and it starts Friday.'],
        ['X', 'Autumn menu lands Friday. Chestnut tart is the one.'],
      ] as [string, string][],
      links: ['Open the drafts in Antwork', 'Add photos'],
      confirm: 'Publish the X one now',
      done: 'Published on X. The other two are still drafts.',
    },
  },
  es: {
    metaTitle: 'Publica en Instagram, LinkedIn y X desde Telegram | Antwork',
    metaDescription:
      'Redacta, programa y publica en redes sociales desde un chat de Telegram: pon OpenClaw o Hermes Agent detrás de tu propio bot de Telegram y conéctalo a Antwork.',
    crumb: 'Automatiza',
    contextNote: 'Tu bot, tu agente, un conector',
    heroEyebrow: 'Antwork en Telegram',
    h1: 'Publica en redes sociales desde Telegram',
    proofEyebrow: 'En Telegram',
    proofTitle: 'Qué hace un mensaje a tu bot',
    dotFieldChips: ['OpenClaw o Hermes Agent', 'Tu propio bot de Telegram', 'Apruebas cada publicación'],
    lede:
      'Crea un bot de Telegram, pon OpenClaw o Hermes Agent detrás y conecta el agente a Antwork. A partir de ahí, un mensaje a tu bot redacta, programa y publica en tus cuentas sociales.',
    fine: `Gratis para ${PLANS.free.accounts} cuentas sociales. Sin tarjeta y sin clave de API.`,
    pickAssistant: 'Elige tu agente',
    botLink: 'Crea el bot',
    shortAnswer: 'Respuesta corta',
    shortQuestion: '¿Puedo publicar en redes sociales desde Telegram?',
    yesLine: 'Sí, a través de un agente de IA que responde como tu propio bot de Telegram.',
    answer: (n: number) =>
      `El bot con el que chateas es tuyo. Lo creas con @BotFather y un agente de IA que ejecutas tú, OpenClaw o Hermes Agent, responde a través de él. Conecta ese agente al servidor MCP de Antwork una vez y, a partir de ahí, basta un mensaje de Telegram para redactar, programar o publicar en cualquiera de las ${n} redes que admite Antwork, con cada publicación escrita para su propia cuenta.`,
    facts: [
      { title: 'Tú escribes, el agente publica', body: 'Tu agente lee tus publicaciones recientes, escribe el borrador y lo envía a través de Antwork.' },
      { title: 'Todas las redes, un conector', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, canales de Telegram y ubicaciones de Google Business Profile.' },
      { title: 'Nada sale sin que lo pidas', body: 'Los borradores se quedan como borradores. Programar o publicar es un paso aparte que tú pides.' },
    ],
    botEyebrow: 'Primero, el bot',
    botTitle: 'Crea tu bot de Telegram',
    botSub: 'Los dos agentes empiezan aquí. Lleva un minuto, dentro del propio Telegram.',
    botSteps: [
      { title: 'Abre @BotFather', body: 'En Telegram, escribe a @BotFather y envía /newbot.' },
      { title: 'Ponle nombre', body: 'Elige un nombre visible y un usuario que termine en "bot", como nighthawk_posts_bot.' },
      { title: 'Guarda el token', body: 'BotFather te responde con un token. Tu agente lo necesita, y quien lo tenga controla el bot, así que guárdalo en privado.' },
    ],
    officialNote:
      'Los bots son una función oficial de Telegram, creados con su propio @BotFather. A diferencia de las opciones de WhatsApp, nada se vincula a tu cuenta personal como segundo dispositivo.',
    routesEyebrow: 'Los agentes',
    routesTitle: 'Dos agentes que responden como tu bot',
    routesSub: 'Los dos son de código abierto y se ejecutan en tu propio ordenador o servidor. Cada uno solo responde a quien tú permitas.',
    routes: {
      openclaw: {
        who: 'Un agente de código abierto que ejecutas tú. Su gateway recibe mensajes directos y grupos de Telegram, y el agente que hay detrás llega a Antwork.',
        steps: [
          'Ejecuta el comando de abajo en la máquina donde corre OpenClaw y aprueba Antwork en el navegador.',
          'Ejecuta openclaw channels add --channel telegram --token seguido del token de tu bot, y después openclaw gateway.',
          'Escribe a tu bot y ejecuta openclaw pairing approve telegram con el código de openclaw pairing list telegram. Los códigos duran una hora.',
        ],
      },
      hermes: {
        who: 'El agente de código abierto de Nous Research. Su gateway de mensajería responde en Telegram con las mismas herramientas que la terminal.',
        steps: [
          'Ejecuta el comando de abajo y aprueba Antwork en el navegador. El gateway nunca abre uno, así que hazlo antes en una terminal.',
          'Ejecuta hermes gateway setup y elige Telegram, o pon TELEGRAM_BOT_TOKEN y tu ID numérico en TELEGRAM_ALLOWED_USERS en ~/.hermes/.env.',
          'Arranca hermes gateway y escribe a tu bot. Sin un usuario permitido, no responde a nadie.',
        ],
      },
    } satisfies Record<Route, RouteCopy>,
    fullGuide: (name: string) => `Guía completa de ${name}`,
    copy: 'Copiar',
    copied: 'Copiado',
    promptsEyebrow: 'Qué enviar',
    promptsTitle: 'Mensajes para tu bot',
    promptsSub: 'Mensajes normales. Tu agente elige las herramientas de Antwork.',
    prompts: [
      'Anuncia el nuevo menú en Instagram, LinkedIn y X, cada uno con mi tono de siempre. Solo borradores.',
      'Programa el de LinkedIn para el martes a las 9:00.',
      '¿Qué sale esta semana?',
      '¿Cuál de mis publicaciones funcionó mejor el mes pasado, y por qué?',
      'La publicación de X ha fallado. Vuelve a intentarlo.',
      'Convierte este artículo del blog en una publicación de LinkedIn y un hilo de X.',
    ],
    faqEyebrow: 'Preguntas',
    faqTitle: 'Publicar desde Telegram, resuelto',
    faq: (n: number) => [
      {
        question: '¿Hay un bot de Telegram de Antwork al que pueda escribir?',
        answer:
          'No uno con el que chatear. Creas tu propio bot con @BotFather y tu agente responde a través de él, así la redacción se queda en la IA que ejecutas y la publicación en Antwork. El bot propio de Antwork hace una sola cosa: publica en un canal de Telegram que conectes.',
      },
      {
        question: '¿Pueden otras personas escribir a mi bot y publicar en mis cuentas?',
        answer:
          'No, salvo que tú lo permitas. OpenClaw obliga a cada persona nueva a emparejarse primero, y tú apruebas el código. Hermes Agent solo responde a los IDs de TELEGRAM_ALLOWED_USERS y rechaza a todos los demás.',
      },
      {
        question: '¿En qué redes puedo publicar desde Telegram?',
        answer: `En las ${n} que admite Antwork: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon, canales de Telegram y ubicaciones de Google Business Profile.`,
      },
      {
        question: '¿Puede Antwork publicar en mi canal de Telegram?',
        answer:
          'Sí. Añade el bot de Antwork al canal como administrador con el permiso de publicar mensajes y conecta el canal desde Conexiones en Antwork. A partir de ahí el canal es una cuenta más en la que tu agente puede redactar, programar y publicar. Los grupos también sirven: añade el bot como miembro. Los chats personales no se pueden conectar.',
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
        question: '¿Cuánto cuesta?',
        answer: `El plan Free de Antwork incluye ${PLANS.free.accounts} cuentas sociales y ${PLANS.free.postsPerMonth} publicaciones al mes, sin tarjeta. OpenClaw y Hermes Agent son de código abierto; los ejecutas en tu propia máquina.`,
      },
    ],
    linkWhatsApp: 'Publica desde WhatsApp',
    linkIndex: 'Todos los agentes de IA que funcionan con Antwork',
    linkSocials: 'Reglas de publicación por red',
    linkDocs: 'Documentación del servidor MCP',
    linkChannelRules: 'Reglas de publicación en canales de Telegram',
    channelHubLine: 'Esta página trata de manejar Antwork desde un chat de Telegram; publicar en tu canal de Telegram tiene su propia página, con la configuración del bot y los límites.',
    channelHubLink: 'Programador de canales de Telegram',
    channelEyebrow: 'Tu canal',
    channelTitle: 'Publica en un canal de Telegram',
    channelSub:
      'Antwork también puede publicar en un canal de Telegram que gestiones, a través del bot propio de Antwork. El canal pasa a ser una cuenta más en Antwork, para que publiques tú o tu agente.',
    channelSteps: [
      { title: 'Añade el bot', body: 'En los administradores de tu canal, añade el bot de Antwork y deja activado el permiso de publicar mensajes. Conexiones te dice qué bot es.' },
      { title: 'Conecta el canal', body: 'En Antwork, abre Conexiones, elige Telegram y escribe el @usuario del canal, o su id numérico si es privado.' },
      { title: 'Publica en él', body: 'Redacta, programa y publica en el canal como en cualquier otra cuenta, desde la web o desde tu agente.' },
    ],
    ctaTitle: 'Envía tu primera publicación por Telegram',
    ctaBody: 'Crea el bot, conecta tu agente a Antwork una vez y publica desde Telegram.',
    proof: {
      host: 'Telegram · tu bot',
      ask: 'Anuncia el nuevo menú en Instagram, LinkedIn y X. Primero borradores.',
      reply: 'Tres borradores, cada uno con el tono de su cuenta:',
      drafts: [
        ['Instagram', 'El otoño ya está en la carta 🍂 Crema de calabaza, risotto de setas y nuestra primera tarta de castañas. Desde el viernes.'],
        ['LinkedIn', 'Nueva temporada, nuevo menú. Lo hemos rehecho alrededor de tres granjas locales, y empieza el viernes.'],
        ['X', 'El menú de otoño llega el viernes. La tarta de castañas es la estrella.'],
      ] as [string, string][],
      links: ['Abrir los borradores en Antwork', 'Añadir fotos'],
      confirm: 'Publica ya el de X',
      done: 'Publicado en X. Los otros dos siguen como borradores.',
    },
  },
}
