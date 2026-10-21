import React from 'react'
import Image from 'next/image'
import { ArrowRight, ArrowUpRight, Check, CircleUser, Minus, Plus } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { StartLink } from '@/components/marketing/start-link'
import { SectionSeen } from '@/components/landing/section-seen'
import { fill, type L } from '@/components/socials/socials-content'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { getPlatformLogo } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'
import { faqStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LANDING_V5 } from './landing-v5-content'
import { PromptHero } from './prompt-hero'
import { WhereYouWork } from './where-you-work'
import { CopyMcpUrl } from './copy-mcp-url'
import { HeroGrid } from './hero-grid'
import { ProductShot } from './product-shot'
import { DraftingCards } from './drafting-cards'
import { AsciiColony } from './ascii-colony'
import { NetworkConstellation } from './network-constellation'
import { Appear, RevealScope, Typed } from './motion'

const PLATFORMS = ['instagram', 'tiktok', 'facebook', 'linkedin', 'youtube', 'x', 'threads', 'pinterest'] as const
const PLATFORM_NAMES: Record<string, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  x: 'X',
  threads: 'Threads',
  pinterest: 'Pinterest',
}
const AGENTS = [
  { logo: '/claude-logo.png', name: 'Claude', href: '/automate/claude' },
  { logo: '/claude-code-bot-icon.png', name: 'Claude Code', href: '/automate/claude-code' },
  { logo: '/mcp-clients/chatgpt-logo.png', name: 'ChatGPT', href: '/automate/chatgpt' },
  { logo: '/mcp-clients/codex-logo.png', name: 'Codex', href: '/automate/codex' },
  { logo: '/cursor-logo.png', name: 'Cursor', href: '/automate/cursor' },
  { logo: '/mcp-clients/gemini-logo.png', name: 'Gemini CLI', href: '/automate/gemini-cli' },
  { logo: '/openclaw-logo.png', name: 'OpenClaw', href: '/automate/openclaw' },
]

const LABEL = 'font-mono text-[11px] font-medium uppercase tracking-[0.14em]'
const H2 = 'font-ibm-plex font-light text-[36px] md:text-[54px] leading-[1.08] tracking-[-0.03em] text-ink'
const PAD = 'px-[18px] md:px-10 lg:px-[160px]'

/**
 * The headline with its accent words under an orange highlighter stroke. A
 * background gradient rather than a pseudo-element, so the stroke follows the
 * words onto a second line on phones.
 */
function AccentedTitle({ text, accent }: { text: string; accent: string }) {
  const at = text.indexOf(accent)
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <span className="bg-[linear-gradient(transparent_58%,rgba(255,109,31,0.32)_58%,rgba(255,109,31,0.32)_90%,transparent_90%)] px-[0.06em] [box-decoration-break:clone] [-webkit-box-decoration-break:clone]">
        {accent}
      </span>
      {text.slice(at + accent.length)}
    </>
  )
}

function PlatformLogo({ platform, size }: { platform: string; size: number }) {
  return (
    <Image
      src={getPlatformLogo(platform) ?? ''}
      alt=""
      width={size}
      height={size}
      unoptimized
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  )
}

function Section({
  id,
  label,
  title,
  sub,
  children,
}: {
  id?: string
  label: string
  title: string
  sub?: string
  children: React.ReactNode
}) {
  return (
    <section id={id} className={cn('scroll-mt-24 pt-24 md:pt-[110px]', PAD)}>
      <div className="mx-auto flex max-w-[1120px] flex-col items-center">
        <span className={cn(LABEL, 'text-ink-soft')}>[{label}]</span>
        <h2 className={cn(H2, 'mt-3.5 text-center')}>{title}</h2>
        {sub && <p className="mt-3.5 max-w-[620px] text-center text-[16px] leading-[1.55] text-ink-soft">{sub}</p>}
        <div className="mt-12 md:mt-14 w-full">{children}</div>
      </div>
    </section>
  )
}

/** The dark bar above the header: one live product announcement. */
export function LandingAnnouncement({ locale }: { locale: string }) {
  const t = (l: L) => (locale === 'es' ? l.es : l.en)
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 bg-[#151412] px-4 py-2.5 text-center">
      <span className="font-mono text-[12px] md:text-[13px] text-white">{t(LANDING_V5.announcement)}</span>
      <Link
        href={'/socials/tiktok' as never}
        className="rounded-[3px] border border-white px-2.5 py-1 font-mono text-[11.5px] text-white hover:bg-white hover:text-ink"
      >
        {t(LANDING_V5.announcementCta)} ›
      </Link>
    </div>
  )
}

/**
 * The page's closing call to action, rendered in the shared footer's CTA slot
 * so the page does not end on two of them.
 */
export function landingFooterCta(locale: string) {
  const l = (x: L) => fill(locale === 'es' ? x.es : x.en, { free: FREE_ACCOUNT_ALLOWANCE })
  return {
    title: l(LANDING_V5.final.title),
    description: l(LANDING_V5.final.sub),
    action: (
      <div className="flex flex-wrap items-center gap-5">
        <StartLink
          label={l(LANDING_V5.start)}
          className="inline-flex items-center gap-2 text-[14px] font-semibold text-white hover:text-flame"
        />
        <CopyMcpUrl dark label={l(LANDING_V5.copy)} copiedLabel={l(LANDING_V5.copied)} />
      </div>
    ),
    // Beside the ask: the antwork wordmark in ASCII, with ants carrying posts.
    visual: (
      <div className="flex h-[300px] items-center justify-center overflow-hidden" aria-hidden>
        <AsciiColony className="select-none whitespace-pre text-[10px] text-flame md:text-[11px]" />
      </div>
    ),
  }
}

/**
 * The landing page, as designed in antwork.pen ("Landing — agentic scheduler,
 * ColdIQ-style"): your AI running your social media, shown as one prompt
 * becoming a scheduled week across every network.
 *
 * Rendered between the shared header and footer by the landing route.
 */
export function LandingV5({ locale }: { locale: string }) {
  const es = locale === 'es'
  const vars = {
    free: FREE_ACCOUNT_ALLOWANCE,
    next: FREE_ACCOUNT_ALLOWANCE + 1,
    price: ACCOUNT_PRICE_USD,
    days: MAX_SCHEDULE_DAYS,
    count: PLATFORMS.length,
  }
  const t = (l: L) => fill(es ? l.es : l.en, vars)
  const C = LANDING_V5
  const S = C.shot

  return (
    <>

      <div className="relative bg-[#FFFEF9] pb-24 md:pb-[120px]">
        <HeroGrid />

        {/* Hero */}
        <section className={cn('relative pt-16 md:pt-24', PAD)}>
          <div className="mx-auto flex max-w-[1120px] flex-col items-center text-center">
            <span className={cn(LABEL, 'text-flame')}>[{t(C.kicker)}]</span>
            <h1 className="mt-[18px] font-[family-name:var(--font-plus-jakarta-sans)] font-bold text-[42px] md:text-[72px] leading-[1.04] tracking-[-0.035em] text-[#141311]">
              <AccentedTitle text={t(C.h1)} accent={t(C.h1Accent)} />
            </h1>
            <p className="mt-4 max-w-[620px] text-[16px] md:text-[17px] leading-[1.55] text-ink-soft">{t(C.lede)}</p>
            <div className="mt-10 flex w-full justify-center">
              <PromptHero
                prompts={C.prompts.map((p) => ({ chip: t(p.chip), text: t(p.text) }))}
                placeholder={t(C.promptPlaceholder)}
                startLabel={t(C.start)}
                publishesTo={t(C.publishesTo)}
                platforms={PLATFORMS.map((p) => ({ id: p, name: PLATFORM_NAMES[p] }))}
              />
            </div>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
              <span className="text-[13px] text-ink-soft">{t(C.worksWith)}</span>
              {AGENTS.map((a) => (
                <Link key={a.name} href={a.href as never} className="group flex items-center gap-[7px]">
                  <Image src={a.logo} alt="" width={18} height={18} className="h-[18px] w-[18px] object-contain" />
                  <span className="text-[14px] font-semibold text-ink group-hover:text-flame">{a.name}</span>
                </Link>
              ))}
              <span className="font-mono text-[13px] text-ink-soft">{t(C.anyClient)}</span>
            </div>

            {/* The product: one session, from the request to a scheduled week. */}
            <div className="mt-16 md:mt-[72px] w-full" data-hero-grid-anchor>
              <ProductShot
                copy={{
                  chatTitle: t(S.chatTitle),
                  chat: t(S.chat),
                  request: t(S.request),
                  stepRead: `${t(S.stepRead)} · ${t(S.stepReadMeta)}`,
                  reply: t(S.reply),
                  stepDrafted: t(S.stepDrafted),
                  stepChecked: t(S.stepChecked),
                  approve: t(S.approve),
                  stepUpdated: t(S.stepUpdated),
                  stepScheduling: t(S.stepScheduling),
                  stepScheduled: t(S.stepScheduled),
                  done: t(S.done),
                  attach: t(S.attach),
                  stepMedia: t(S.stepMedia),
                  stepScheduledMore: t(S.stepScheduledMore),
                  final: t(S.final),
                  badgeAll: t(S.badgeAll),
                  input: t(S.input),
                  tableTitle: t(S.tableTitle),
                  tableCount: t(S.tableCount),
                  colWhen: t(S.colWhen),
                  colAccount: t(S.colAccount),
                  colPost: t(S.colPost),
                  colStatus: t(S.colStatus),
                  draft: t(S.draft),
                  scheduled: t(S.scheduled),
                  needsVideo: t(S.needsVideo),
                  badgeDrafting: t(S.badgeDrafting),
                  badgeDrafts: t(S.badgeDrafts),
                  badgeScheduling: t(S.badge),
                  badgeDone: t(S.badgeDone),
                  xMovedTo: t(S.xMovedTo),
                  rows: S.rows.map((r) => ({ when: t(r.when), platform: r.platform, post: t(r.post), status: r.status })),
                }}
              />
            </div>
          </div>
        </section>

        {/* Where you work. `#how-it-works` is what the header links to. */}
        <Section id="how-it-works" label={t(C.where.label)} title={t(C.where.title)} sub={t(C.where.sub)}>
          <WhereYouWork
            copy={{
              tabs: C.where.tabs.map((x) => ({ id: x.id, name: t(x.name), body: t(x.body) })),
              request: t(C.where.request),
              callContext: t(C.where.callContext),
              callCampaign: t(C.where.callCampaign),
              callSchedule: t(C.where.callSchedule),
              done: t(C.where.done),
              mediaResult: t(C.where.mediaResult),
              moreResult: t(C.where.moreResult),
              allDone: t(C.where.allDone),
              followUp: t(C.where.followUp),
              send: t(C.where.send),
              web: {
                postTo: t(C.where.webPostTo),
                count: t(C.where.webCount),
                draft: t(C.where.webDraft),
                preview: t(C.where.webPreview),
                when: t(C.where.webWhen),
                schedule: t(C.where.webSchedule),
                likes: t(C.where.webLikes),
                copyFor: t(C.where.webCopyFor),
                shared: t(C.where.webShared),
                scheduledToast: t(C.where.webScheduledToast),
                scheduledBtn: t(C.where.webScheduledBtn),
              },
              chatInput: t(C.where.chatInput),
              chatPanel: {
                request: t(C.where.chatPanel.request),
                readMeta: t(C.where.chatPanel.readMeta),
                intro: t(C.where.chatPanel.intro),
                drafts: C.where.chatPanel.drafts.map((d) => ({ platform: d.platform, name: d.name, limit: d.limit, text: t(d.text) })),
                needsVideo: t(C.where.chatPanel.needsVideo),
                open: t(C.where.chatPanel.open),
                approve: t(C.where.chatPanel.approve),
                done: t(C.where.chatPanel.done),
                attach: t(C.where.chatPanel.attach),
                final: t(C.where.chatPanel.final),
                scheduled: t(C.where.chatPanel.scheduled),
              },
              scheduled: t(S.scheduled).toLowerCase(),
              needsVideo: t(S.needsVideo).toLowerCase(),
              rows: [4, 5, 6, 3, 7].map((i) => ({
                network: PLATFORM_NAMES[S.rows[i].platform],
                when: t(S.rows[i].when),
                post: t(S.rows[i].post),
                status: S.rows[i].status === 'needsVideo' ? 'needsVideo' : 'scheduled',
              })),
            }}
          />
        </Section>

        {/* Drafting. `#features` is what the header links to. */}
        <Section id="features" label={t(C.drafting.label)} title={t(C.drafting.title)} sub={t(C.drafting.sub)}>
          <DraftingCards
            copy={{
              routeTitle: t(C.drafting.routeTitle),
              routeBody: t(C.drafting.routeBody),
              routeLink: t(C.drafting.routeLink),
              routeAsk: t(C.drafting.routeAsk),
              routeChecking: t(C.drafting.routeChecking),
              routeBest: t(C.drafting.routeBest),
              routes: C.drafting.routes.map((r) => ({ platform: r.platform, best: t(r.best), what: t(r.what), skip: r.skip })),
              routeDone: t(C.drafting.routeDone),
              learnTitle: t(C.drafting.learnTitle),
              learnBody: t(C.drafting.learnBody),
              learnLink: t(C.drafting.learnLink),
              learnPosts: C.drafting.learnPosts.map((p) => ({
                label: t(p.label),
                text: t(p.text),
                result: t(p.result),
                height: p.height,
                best: p.best,
                built: p.built,
              })),
              learnInsight: t(C.drafting.learnInsight),
              learnBuilt: t(C.drafting.learnBuilt),
              learnLoop: t(C.drafting.learnLoop),
            }}
          />
        </Section>

        {/* Pricing */}
        <SectionSeen section="pricing" />
        <Section id="pricing" label={t(C.pricing.label)} title={t(C.pricing.title)} sub={t(C.pricing.sub)}>
          <div className="grid border border-rule bg-band md:grid-cols-3">
            <Plan dots={1} plan={C.pricing.free} t={t} href={null} />
            <Plan dots={2} plan={C.pricing.perAccount} t={t} href={null} featured />
            <Plan dots={3} plan={C.pricing.brands} t={t} href="/contact" />
          </div>
          <p className="mt-5 text-center text-[13px] text-ink-soft">
            {t(C.pricing.note)} <span className="font-semibold text-ink">{t(C.pricing.noteStrong)}</span>
          </p>
        </Section>

        {/* Who it's for */}
        <Section label={t(C.who.label)} title={t(C.who.title)} sub={t(C.who.sub)}>
          <RevealScope step={500} className="grid border-l border-t border-rule sm:grid-cols-2 lg:grid-cols-4">
            {C.who.cards.map((card, i) => (
              <WhoExchange key={i} n={i} card={card} t={t} you={t(C.who.you)} yourAi={t(C.who.yourAi)} />
            ))}
          </RevealScope>
          <div className="mt-5 flex flex-col gap-3 md:flex-row md:items-center">
            <span className="flex-1 text-[13px] text-ink-soft">{t(C.who.languages)}</span>
            <Link href={'/docs' as never} className="inline-flex w-fit items-center gap-1.5 text-[13px] font-semibold text-ink hover:text-flame">
              {t(C.who.docs)}
              <ArrowRight className="h-3 w-3" aria-hidden />
            </Link>
          </div>
        </Section>

        {/* Networks */}
        <Section label={t(C.networks.label)} title={t(C.networks.title)} sub={t(C.networks.sub)}>
          <div className="flex flex-col items-center gap-4">
            <NetworkConstellation
              agents={[...AGENTS, { logo: '/vscode-logo.png', name: 'VS Code', href: '/automate/vscode' }].map((a) => ({
                key: a.href,
                name: a.name,
                logo: a.logo,
                href: a.href,
              }))}
              networks={PLATFORMS.map((p) => ({
                key: p,
                name: PLATFORM_NAMES[p],
                logo: getPlatformLogo(p) ?? '',
                href: `/socials/${p}`,
                detail: t(C.networks.formats[p]),
              }))}
              agentsLabel={t(C.networks.agentsRing)}
              networksLabel={t(C.networks.networksRing)}
            />
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
              <Link href={'/socials' as never} className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink hover:text-flame">
                {t(C.networks.link)}
                <ArrowUpRight className="h-3 w-3" aria-hidden />
              </Link>
            </div>
          </div>
        </Section>

        {/* FAQ, and the same questions as FAQPage data. */}
        <SectionSeen section="faq" />
        <StructuredData data={[faqStructuredData(C.faq.map((item) => ({ question: t(item.q), answer: t(item.a) })))]} />
        <Section id="faq" label={t(C.faqLabel)} title={t(C.faqTitle)}>
          <div className="border border-rule">
            {C.faq.map((item, i) => (
              <details key={i} open={i === 0} className="group border-b border-rule last:border-b-0 open:bg-band">
                <summary className="flex cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="w-14 shrink-0 border-r border-rule py-[18px] pl-[18px] font-mono text-[11px] text-ink-muted">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="flex-1 px-[22px] py-4 text-[15px] text-ink">{t(item.q)}</span>
                  <span className="flex w-[52px] shrink-0 items-start justify-center border-l border-rule pt-[18px]">
                    <Plus className="h-4 w-4 text-ink group-open:hidden" aria-hidden />
                    <Minus className="hidden h-4 w-4 text-ink group-open:block" aria-hidden />
                  </span>
                </summary>
                <p className="-mt-2 pb-5 pl-[78px] pr-[74px] text-[13.5px] leading-[1.6] text-ink-soft">{t(item.a)}</p>
              </details>
            ))}
          </div>
        </Section>

      </div>
    </>
  )
}

type PlanCopy = {
  name: L
  price: L
  per: L
  desc: L
  chip: L
  head: L
  items: L[]
  cta: L
}

function Plan({
  dots,
  plan,
  t,
  href,
  featured,
}: {
  dots: number
  plan: PlanCopy
  t: (l: L) => string
  href: string | null
  featured?: boolean
}) {
  const buttonClass = cn(
    'mt-auto inline-flex w-full items-center justify-center gap-2 rounded-[4px] py-3 text-[13.5px] font-semibold',
    featured
      ? 'border-[1.5px] border-ink bg-flame text-white shadow-[0_3px_0_0_theme(colors.ink.DEFAULT)]'
      : 'border border-rule bg-white text-ink hover:border-ink'
  )
  return (
    <div className={cn('flex flex-col border-rule px-[22px] pt-6 pb-[22px] text-left max-md:border-b md:border-r md:last:border-r-0', featured && 'bg-white')}>
      <span className="flex gap-[3px]" aria-hidden>
        {Array.from({ length: dots }, (_, i) => (
          <span key={i} className={cn('h-2 w-2 rounded-[1px]', featured ? 'bg-flame' : 'bg-rule-strong')} />
        ))}
      </span>
      <span className="mt-4 text-[15px] font-medium text-ink">{t(plan.name)}</span>
      <span className="mt-2.5 flex items-end gap-2">
        <span className="font-ibm-plex font-light text-[44px] leading-none tracking-[-0.03em] text-ink">{t(plan.price)}</span>
        <span className="pb-1 text-[13px] text-ink-soft">{t(plan.per)}</span>
      </span>
      <p className="mt-3 text-[13.5px] leading-[1.5] text-ink-soft">{t(plan.desc)}</p>
      <span className="mt-4 flex items-center gap-2 rounded-[4px] border border-rule bg-white px-2.5 py-2 text-[12.5px] font-semibold text-ink">
        <CircleUser className="h-3.5 w-3.5 text-ink-soft" aria-hidden />
        {t(plan.chip)}
      </span>
      <span className="my-5 h-px bg-rule" />
      <span className="text-[13px] font-semibold text-ink">{t(plan.head)}</span>
      <ul className="mt-3 mb-6 flex flex-col gap-[9px]">
        {plan.items.map((it) => (
          <li key={it.en} className="flex gap-2 text-[13px] leading-[1.45] text-ink-soft">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {t(it)}
          </li>
        ))}
      </ul>
      {href ? (
        <Link href={href as never} className={buttonClass}>
          {t(plan.cta)}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      ) : (
        <StartLink label={t(plan.cta)} className={buttonClass} />
      )}
    </div>
  )
}

/**
 * One audience as one exchange with its AI (antwork.pen "WHO IT'S FOR — alt
 * D"): the ask types out, then the reply lands, each card a beat after the one
 * before it.
 */
function WhoExchange({
  n,
  card,
  t,
  you,
  yourAi,
}: {
  n: number
  card: { title: L; body: L; networks: string[]; ask: L; reply: L }
  t: (l: L) => string
  you: string
  yourAi: string
}) {
  return (
    <div className={cn('flex min-h-[400px] flex-col gap-3.5 border-b border-r border-rule p-[22px] text-left', n === 0 && 'bg-white')}>
      <div className="flex items-center">
        <span className="font-mono text-[10.5px] tracking-[0.14em] text-[#C2410C]">[0{n + 1}]</span>
        <span className="ml-auto flex gap-1.5">
          {card.networks.map((p) => (
            <PlatformLogo key={p} platform={p} size={14} />
          ))}
        </span>
      </div>
      <h3 className="font-ibm-plex text-[22px] font-light leading-[1.15] tracking-[-0.01em] text-ink">{t(card.title)}</h3>
      <p className="text-[13px] leading-[1.5] text-ink-soft">{t(card.body)}</p>
      <div className="mt-auto flex flex-col gap-2.5 pt-4">
        <div className="flex flex-col gap-1 rounded-[10px_10px_2px_10px] bg-band px-3 py-2.5">
          <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-soft">{you}</span>
          <Typed i={n * 3} speed={24} text={t(card.ask)} className="text-[13px] leading-[1.45] text-ink" />
        </div>
        <Appear i={n * 3 + 2} className="flex flex-col gap-1.5 rounded-[10px_10px_10px_2px] bg-[#1C1B19] px-3 py-2.5">
          <span className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#B8B2AA]">
            <span className="h-1.5 w-1.5 rounded-full bg-flame" aria-hidden />
            {yourAi}
          </span>
          <span className="text-[13px] leading-[1.45] text-white">{t(card.reply)}</span>
        </Appear>
      </div>
    </div>
  )
}
