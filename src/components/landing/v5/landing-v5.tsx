import React from 'react'
import Image from 'next/image'
import { ArrowRight, ArrowUpRight, Minus, Plus, Sparkles } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { StartLink } from '@/components/marketing/start-link'
import { CopySetupPrompt } from '@/components/setup/copy-setup-prompt'
import { setupPagePrompt } from '@/lib/mcp-setup-prompt'
import { SectionSeen } from '@/components/landing/section-seen'
import { fill, type L } from '@/components/socials/socials-content'
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars'
import { LandingPlans } from '@/components/pricing/landing-plans'
import { SelfHostNote } from '@/components/pricing/self-host-note'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { getPlatformLogo } from '@/lib/platform-utils'
import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'
import { automationPlatformsForClient, automationSlug } from '@/lib/automation-pages'
import { cn } from '@/lib/utils'
import { faqStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LANDING_V5 } from './landing-v5-content'
import { PromptHero } from './prompt-hero'
import { HeroSnow } from '@/components/promo/holiday'
import { holidaySaleNow } from '@/lib/billing/holiday-offer'
import { WhereYouWork } from './where-you-work'
import { CopyMcpUrl } from './copy-mcp-url'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { HeroGrid, PageGrid } from './hero-grid'
import { ProductShot } from './product-shot'
import { PostFromYourAi, type PostFromAiClient } from './post-from-your-ai'
import { NetworkConstellation } from './network-constellation'
import { ORBIT_PLATFORMS as PLATFORMS, ORBIT_PLATFORM_NAMES as PLATFORM_NAMES, networkHref, orbitAgents, orbitNetworks } from './constellation-marks'
import { RevealScope, Typed } from './motion'
import { WhoArt } from './who-art'
import { OpenSourceBody } from './open-source-section'
import { GitHubMark } from '@/components/open-source/github-mark'
import { TrackedRepoLink } from '@/components/open-source/tracked-repo-link'
import { REPOSITORY_URL } from '@/lib/repository'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

// The strip under the prompt names the same agents as the orbit rings.
const AGENTS = orbitAgents()

/**
 * The assistants "Post from your AI" lists, in the order the page names them.
 * Antigravity stays on the orbit only.
 */
const POST_FROM_AI_CLIENTS: McpClientId[] = ['claude-desktop', 'claude-code', 'chatgpt', 'codex', 'cursor', 'grok']

/** Each listed client with every network it posts to, each linking to an /automate page. */
function postFromAiClients(t: (l: L) => string): PostFromAiClient[] {
  const C = LANDING_V5.postFromAi
  return POST_FROM_AI_CLIENTS.map((id) => {
    const meta = MCP_CLIENTS.find((c) => c.id === id)
    if (!meta) throw new Error(`landing-v5: unknown MCP client "${id}"`)
    const vars = { client: meta.name }
    const hubHref = `/automate/${automationSlug(id)}`
    return {
      key: id,
      name: meta.name,
      logo: meta.logo,
      line: t(C.clients[id]),
      hubHref,
      setup: fill(t(C.setup), vars),
      panelTitle: fill(t(C.panelTitle), vars),
      panelSub: fill(t(C.panelSub), vars),
      // A network without its own page for this client goes to the client's
      // hub, not the network's /socials page: the section exists to put
      // visitors on /automate.
      platforms: automationPlatformsForClient(id).map((p) => {
        const leaf = p.href.startsWith('/automate/')
        return {
          platform: p.platform,
          name: p.displayName,
          logo: getPlatformLogo(p.platform) ?? '',
          href: leaf ? p.href : hubHref,
          detail: leaf ? t(C.leafDetail) : fill(t(C.hubDetail), vars),
        }
      }),
    }
  })
}

const LABEL = 'font-mono text-[11px] font-medium uppercase tracking-[0.14em]'
const H2 = 'font-ibm-plex font-light text-[36px] md:text-[54px] leading-[1.08] tracking-[-0.03em] text-ink'
const PAD = 'px-[18px] md:px-10 lg:px-[160px]'

/**
 * Copy with `**phrase**` marks rendered as bold ink, so each section's key
 * phrase reads at a glance. `plain` strips the marks wherever the text leaves
 * the page (structured data, attributes).
 */
function Rich({ text, strong = 'text-ink' }: { text: string; strong?: string }) {
  const parts = text.split('**')
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <strong key={i} className={cn('font-semibold', strong)}>
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  )
}

const plain = (text: string) => text.split('**').join('')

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
  titleAccent,
  labelTone = 'text-ink-soft',
  sub,
  bodyClassName,
  children,
}: {
  id?: string
  label: string
  title: string
  /** Words of `title` under the highlighter stroke. */
  titleAccent?: string
  /** The kicker's colour; Open source's is the accent, as its frame has it. */
  labelTone?: string
  sub?: string
  /** Overrides the space above the body (Open source's is tighter). */
  bodyClassName?: string
  children: React.ReactNode
}) {
  return (
    <section id={id} className={cn('relative scroll-mt-24 pt-24 md:pt-[110px]', PAD)}>
      <div className="mx-auto flex max-w-[1120px] flex-col items-center">
        <span className={cn(LABEL, labelTone)}>[{label}]</span>
        <h2 className={cn(H2, 'mt-3.5 text-center')}>{titleAccent ? <AccentedTitle text={title} accent={titleAccent} /> : title}</h2>
        {sub && <p className="mt-3.5 max-w-[620px] text-center text-[16px] leading-[1.55] text-ink-soft"><Rich text={sub} /></p>}
        <div className={cn('w-full', bodyClassName ?? 'mt-12 md:mt-14')}>{children}</div>
      </div>
    </section>
  )
}

/**
 * The page's closing call to action, rendered as the ask above the shared
 * footer so the page does not end on two of them.
 */
export function landingFooterCta(locale: string) {
  const l = (x: L) => fill(locale === 'es' ? x.es : x.en, PLAN_COPY_VARS)
  return {
    title: l(LANDING_V5.final.title),
    description: l(LANDING_V5.final.sub),
    action: (
      <>
        <StartLink placement="final" label={l(LANDING_V5.start)} className={raisedButtonClass('primary', 'lg')} />
        <CopyMcpUrl dark label={l(LANDING_V5.copy)} copiedLabel={l(LANDING_V5.copied)} />
      </>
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
/** The orbit's nine first, then the networks it leaves out, in rules-file order. */
const ALL_NETWORKS: string[] = [
  ...PLATFORMS,
  ...PUBLIC_PLATFORMS.filter((p) => !(PLATFORMS as readonly string[]).includes(p)),
]

function listOf(names: string[], and: string): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`
}

export function LandingV5({
  locale,
  stars = null,
  github,
}: {
  locale: string
  /** The repository's star count once it is shown (`getShownStars`), else null. */
  stars?: number | null
  /** The GitHub button's labels (`aiNative.header.github`). */
  github: { star: string; starOnGitHub: string; aria: string }
}) {
  const es = locale === 'es'
  // Snow on the hero while the holiday sale is open (`holiday-offer.ts`); the page revalidates hourly.
  const snow = holidaySaleNow() !== null
  const vars = {
    // The Free/Pro/Business figures (`{free}`, `{builderPrice}`, …).
    ...PLAN_COPY_VARS,
    days: MAX_SCHEDULE_DAYS,
    // Every network Antwork publishes to, not just the nine the orbit draws.
    count: ALL_NETWORKS.length,
    networksEn: listOf(ALL_NETWORKS.map((p) => PLATFORM_NAMES[p]), 'and'),
    networksEs: listOf(ALL_NETWORKS.map((p) => PLATFORM_NAMES[p]), 'y'),
  }
  const t = (l: L) => fill(es ? l.es : l.en, vars)
  const C = LANDING_V5
  const S = C.shot

  return (
    <>

      <div className="relative bg-[#FFFEF9] pb-24 md:pb-[120px]">
        {/* While the holiday sale is open the snow is the hero's backdrop, so its squared paper steps aside. */}
        {snow ? null : <HeroGrid />}
        <PageGrid />

        {/* Hero */}
        <section className={cn('relative pt-16 md:pt-24', PAD)}>
          <div className="mx-auto flex max-w-[1120px] flex-col items-center text-center">
            {/* The hero's copy and prompt box, with the holiday snow behind them while the sale is open. */}
            <div className="relative isolate flex w-full flex-col items-center pb-14 md:pb-16">
            {snow ? <HeroSnow /> : null}
            <span className={cn(LABEL, 'text-flame')}>[{t(C.kicker)}]</span>
            <h1 className="mt-[18px] font-[family-name:var(--font-plus-jakarta-sans)] font-bold text-[42px] md:text-[72px] leading-[1.04] tracking-[-0.035em] text-[#141311]">
              <AccentedTitle text={t(C.h1)} accent={t(C.h1Accent)} />
            </h1>
            <p className="mt-4 max-w-[620px] text-[16px] md:text-[17px] leading-[1.55] text-ink-soft"><Rich text={t(C.lede)} /></p>
            <div className="mt-10 flex w-full justify-center">
              <PromptHero
                prompts={C.prompts.map((p) => ({ chip: t(p.chip), text: t(p.text) }))}
                placeholder={t(C.promptPlaceholder)}
                startLabel={t(C.start)}
                publishesTo={t(C.publishesTo)}
                platforms={ALL_NETWORKS.map((p) => ({ id: p, name: PLATFORM_NAMES[p], href: networkHref(p) }))}
              />
            </div>
            {/* Open source, one line (antwork.pen "OS 2 · Hero"): the repository,
                the self-hosting guide, and the hosted version as the default. */}
            <p className="mt-5 flex flex-wrap items-center justify-center gap-x-[7px] gap-y-1 text-[13px] leading-[1.5] md:text-[14px]">
              <TrackedRepoLink
                href={REPOSITORY_URL}
                location="hero_repo"
                className="inline-flex items-center gap-[7px] font-semibold text-ink hover:text-flame"
              >
                <GitHubMark className="h-[15px] w-[15px] shrink-0" />
                {t(C.openSourceLine.repo)}
              </TrackedRepoLink>
              <span aria-hidden className="text-[#8C857D]">·</span>
              <TrackedRepoLink
                href="/docs/self-hosting"
                internal
                location="hero_self_host"
                target="guide"
                className="text-ink hover:text-flame hover:underline hover:underline-offset-4"
              >
                {t(C.openSourceLine.selfHost)}
              </TrackedRepoLink>
              <span className="text-ink-soft">{t(C.openSourceLine.cloud)}</span>
            </p>
            {/* How you start: one line the visitor pastes into their own agent, which reads /setup. */}
            <div className="mt-6 flex max-w-full flex-col items-center gap-2.5 text-[14px] text-ink">
              <span>{t(C.setup.lead)}</span>
              <CopySetupPrompt
                prompt={setupPagePrompt(locale)}
                variant="inline"
                copyLabel={t(C.setup.copy)}
                copiedLabel={t(C.setup.copied)}
              />
            </div>
            <div className="mt-11 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 sm:gap-x-6">
              <span className="w-full text-[13px] text-ink-soft sm:w-auto">{t(C.worksWith)}</span>
              {AGENTS.map((a) => (
                <Link key={a.key} href={a.href as never} className="group flex items-center gap-[7px]">
                  <Image src={a.logo} alt="" width={18} height={18} className="h-[18px] w-[18px] object-contain" />
                  <span className="text-[14px] font-semibold text-ink group-hover:text-flame">{a.name}</span>
                </Link>
              ))}
              {/* Any other agent only needs the server URL, which /docs/mcp leads with. */}
              <Link href={'/docs/mcp' as never} className="font-mono text-[13px] text-ink-soft hover:text-flame">
                {t(C.anyClient)}
              </Link>
            </div>
            </div>

            {/* The product: one session, from the request to a scheduled week. */}
            <div className="mt-2 md:mt-2 w-full" data-hero-grid-anchor>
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

        {/* Post from your AI. `#features` is what the header links to. */}
        <Section id="features" label={t(C.postFromAi.label)} title={t(C.postFromAi.title)} sub={t(C.postFromAi.sub)}>
          <PostFromYourAi clients={postFromAiClients(t)} pickerLabel={t(C.postFromAi.picker)} />
          <p className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-[14px] text-ink-soft">
            {t(C.postFromAi.other)}
            <Link href={'/docs/mcp' as never} className="inline-flex items-center gap-1 font-semibold text-ink hover:text-flame">
              {t(C.postFromAi.otherLink)}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </p>
          {/* Proof the posts go out: /live counts every post sent, per day and network (decided 2026-11-10). */}
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-[14px] text-ink-soft">
            {t(C.postFromAi.live)}
            <Link href={'/live' as never} className="inline-flex items-center gap-1 font-semibold text-ink hover:text-flame">
              {t(C.postFromAi.liveLink)}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </p>
        </Section>

        {/* Pricing */}
        <SectionSeen section="pricing" />
        {/* `/pricing`'s header and plans, so the two never tell different stories. */}
        <section id="pricing" className={cn('relative scroll-mt-24 pt-24 md:pt-[110px]', PAD)}>
          <div className="mx-auto max-w-[1440px]">
            <LandingPlans />
            <div className="mt-6 flex flex-col items-center gap-3 text-center">
              <p className="text-[13px] text-ink-soft">
                {t(C.pricing.note)} <span className="font-semibold text-ink">{t(C.pricing.noteStrong)}</span>
              </p>
              <SelfHostNote className="mt-4" />
              <Link href={'/pricing' as never} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink hover:text-flame">
                {t(C.pricing.fullLink)}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          </div>
        </section>

        {/* Who it's for */}
        <Section id="who-its-for" label={t(C.who.label)} title={t(C.who.title)} sub={t(C.who.sub)}>
          <WhoBento cards={C.who.cards} t={t} />
          <div className="mt-5 flex flex-col gap-3 md:flex-row md:items-center">
            <span className="flex-1 text-[13px] text-ink-soft"><Rich text={t(C.who.languages)} /></span>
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
              inner={{ marks: orbitAgents(), label: t(C.networks.agentsRing) }}
              outer={{ marks: orbitNetworks(locale), label: t(C.networks.networksRing) }}
            />
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
              <Link href={'/socials' as never} className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink hover:text-flame">
                {t(C.networks.link)}
                <ArrowUpRight className="h-3 w-3" aria-hidden />
              </Link>
            </div>
          </div>
        </Section>

        {/* Open source: read the code, run it yourself, or use the hosted copy. */}
        <SectionSeen section="open_source" />
        <Section
          id="open-source"
          label={t(C.openSource.label)}
          title={t(C.openSource.title)}
          labelTone="text-flame"
          sub={t(C.openSource.sub)}
          bodyClassName="mt-7"
        >
          <OpenSourceBody
            stars={stars}
            copy={{
              facts: C.openSource.facts.map((f) => ({ title: t(f.title), body: t(f.body) })),
              copy: t(C.openSource.copy),
              copied: t(C.openSource.copied),
              guideLink: t(C.openSource.guideLink),
              github,
            }}
          />
        </Section>

        {/* FAQ, and the same questions as FAQPage data. */}
        <SectionSeen section="faq" />
        <StructuredData data={[faqStructuredData(C.faq.map((item) => ({ question: plain(t(item.q)), answer: plain(t(item.a)) })))]} />
        <Section id="faq" label={t(C.faqLabel)} title={t(C.faqTitle)}>
          <div className="border border-rule bg-[#FFFEF9]">
            {C.faq.map((item, i) => (
              <details key={i} open={i === 0} className="group border-b border-rule last:border-b-0 open:bg-band">
                <summary className="flex cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="w-14 shrink-0 border-r border-rule py-[18px] pl-[18px] font-mono text-[11px] text-ink-muted">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="flex-1 px-[22px] py-4 text-[15px] font-semibold text-ink">{t(item.q)}</span>
                  <span className="flex w-[52px] shrink-0 items-start justify-center border-l border-rule pt-[18px]">
                    <Plus className="h-4 w-4 text-ink group-open:hidden" aria-hidden />
                    <Minus className="hidden h-4 w-4 text-ink group-open:block" aria-hidden />
                  </span>
                </summary>
                <p className="-mt-2 pb-5 pl-[78px] pr-[74px] text-[13.5px] leading-[1.6] text-ink-soft"><Rich text={t(item.a)} /></p>
              </details>
            ))}
          </div>
        </Section>

      </div>
    </>
  )
}

type WhoCard = (typeof LANDING_V5)['who']['cards'][number]

/**
 * The four audiences as a bento (antwork.pen "WHO IT'S FOR — alt J: bento"):
 * content pages get the wide tile. Each tile: its networks, the audience, an
 * illustration (`WhoArt`, animated, exported from the design) and one
 * thing to ask the AI, typed out as the tile scrolls in.
 */
function WhoBento({ cards, t }: { cards: readonly WhoCard[]; t: (l: L) => string }) {
  const [content, creators, apps, shops] = cards
  return (
    <RevealScope step={600} className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <WhoTile n={0} card={content} t={t} tint="bg-[#FFF1E8]" layout="wide" />
        <WhoTile n={1} card={creators} t={t} tint="bg-[#EEF4FF]" layout="tall" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <WhoTile n={2} card={apps} t={t} tint="bg-[#EAF7EF]" layout="row" artBg="bg-white" />
        <WhoTile n={3} card={shops} t={t} tint="bg-[#141311]" layout="row" artBg="bg-[#FFF1E8]" dark />
      </div>
    </RevealScope>
  )
}

function WhoTile({
  n,
  card,
  t,
  tint,
  layout,
  artBg,
  dark = false,
}: {
  n: number
  card: WhoCard
  t: (l: L) => string
  tint: string
  layout: 'wide' | 'tall' | 'row'
  artBg?: string
  dark?: boolean
}) {
  const wide = layout === 'wide'
  const art = (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden',
        layout === 'tall' ? 'h-[150px]' : 'h-[180px] md:h-auto',
        wide && 'md:w-[290px]',
        layout === 'row' && 'rounded-[18px] md:w-[220px]',
        artBg
      )}
    >
      <WhoArt name={card.art} className="w-[240px] md:w-[280px]" />
    </div>
  )
  return (
    <div
      className={cn(
        'group flex overflow-hidden rounded-[28px] text-left',
        tint,
        wide ? 'flex-col-reverse gap-6 p-6 md:flex-row md:p-8 lg:min-h-[420px]' : layout === 'tall' ? 'flex-col gap-3.5 p-6' : 'flex-col-reverse gap-5 p-6 md:flex-row md:min-h-[300px]'
      )}
    >
      {layout === 'tall' && art}
      <div className={cn('flex min-w-0 flex-1 flex-col gap-3', wide && 'justify-center')}>
        <span className="flex gap-1.5">
          {card.networks.map((p) => (
            <span key={p} className="flex rounded-full bg-white p-[7px]">
              <PlatformLogo platform={p} size={14} />
            </span>
          ))}
        </span>
        <h3
          className={cn(
            'font-[family-name:var(--font-plus-jakarta-sans)] font-extrabold leading-[1.1]',
            wide ? 'text-[30px] tracking-[-0.03em] md:text-[40px]' : 'text-[24px] tracking-[-0.02em]',
            dark ? 'text-white' : 'text-[#141311]'
          )}
        >
          {t(card.title)}
        </h3>
        <p className={cn('leading-[1.5]', wide ? 'text-[16px]' : 'text-[14px]', dark ? 'text-[#CFC9BF]' : 'text-[#4A4640]')}>
          <Rich text={t(card.body)} strong={dark ? 'text-white' : 'text-[#141311]'} />
        </p>
        <div className={cn('mt-1 flex items-start gap-2 rounded-[14px] px-3.5 py-2.5', wide && 'md:max-w-[312px]', dark ? 'bg-[#2A2925]' : 'bg-white')}>
          <Sparkles className="mt-0.5 h-[15px] w-[15px] shrink-0 text-flame" aria-hidden />
          <Typed i={n} speed={24} text={t(card.ask)} className={cn('text-[13px] font-semibold leading-[1.45]', dark ? 'text-white' : 'text-[#141311]')} />
        </div>
      </div>
      {layout !== 'tall' && art}
    </div>
  )
}
