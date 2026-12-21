import React from 'react'
import Image from 'next/image'
import { getPlatformLogo } from '@/lib/platform-utils'
import { Link } from '@/i18n/routing'
import { ArrowRight, CalendarClock, Check, ChevronDown, Clapperboard, FileText, GalleryHorizontalEnd, Images, Plus, Type } from 'lucide-react'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import type { PlatformFacts } from '@/lib/automation-pages'
import type { PlatformTool, ToolLink } from '@/lib/cross-links'
import { postFailureHelpPath } from '@/lib/troubleshooting-links'
import { PostTo } from './post-to'
import { HUB } from './socials-hub-content'
import { SOCIAL_COMMON, fill, type FormatIcon, type L, type SocialContent } from './socials-content'
import { StartLink } from '@/components/marketing/start-link'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { AgentLinksCard } from './agent-links-card'
import { CopyButton } from '@/components/docs/copy-button'
import { NetworkConstellation } from '@/components/landing/v5/network-constellation'
import { orbitAgents, orbitCopy, orbitPlatformCentre } from '@/components/landing/v5/constellation-marks'

/**
 * The `/socials/<platform>` landing page, as designed in antwork.pen ("Page -
 * Socials ({platform}) v3"). A marketing page, not a limits page: the arc is
 * promise → problem → how it works → two spotlights → offer → FAQ → action,
 * and every section has its own shape so the page does not read as a stack of
 * identical boxes.
 *
 * A server component: the copy and the FAQ are plain HTML for crawlers, and
 * the only interactive parts (the header and the FAQ's native <details>) need
 * no client state of their own.
 *
 * The scenes are illustrations of the product, not data: names and posts in
 * them are examples. They are aria-hidden so screen readers get the copy.
 */

/**
 * One agent that can drive this platform. `href` is the pair's own page where
 * one exists and the client hub otherwise — see `automationClientsForPlatform`.
 */
interface AutomationLink {
  client: string
  name: string
  href: string
  logo?: string
}

export interface SocialPageTemplateProps {
  locale: string
  /** The platform's slug, for the orbit centred on it in the agent card. */
  slug: string
  platformName: string
  content: SocialContent
  /** Numbers the copy refers to, read from code by the route. */
  vars: Record<string, string | number>
  facts: PlatformFacts
  /** Resolved by the route from the automation matrix. */
  automations?: AutomationLink[]
  tools?: ToolLink[]
  /** This platform's MCP-server roundup, when one is published in this locale. */
  mcpCompare?: McpCompareLink
}

export interface McpCompareLink {
  href: string
  title: string
  description: string
}

export const PEACH = '#FFE3D1'

export function SocialPageTemplate({
  locale,
  slug,
  platformName,
  content: c,
  vars,
  automations = [],
  tools = [],
  mcpCompare,
}: SocialPageTemplateProps) {
  const es = locale === 'es'
  const v = { ...vars, platform: platformName }
  const t = (l: L) => fill(es ? l.es : l.en, v)
  // The landing's orbit, centred on this network: the agents that drive it,
  // each linking to its page for this network where one exists.
  const orbitMarks = orbitAgents(slug)

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      {/* Hero */}
      <section
        className="px-[18px] md:px-10 lg:px-20 pt-12 md:pt-20 pb-16 md:pb-24"
        style={{ background: `radial-gradient(ellipse 70% 90% at 85% 45%, ${PEACH} 0%, #FDFCF9 62%)` }}
      >
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_600px] gap-12 lg:gap-14 items-center">
          <div className="flex flex-col gap-7">
            <nav aria-label="Breadcrumb" className="font-mono text-[12px] text-ink-muted">
              <Link href="/socials" className="hover:text-ink">{t(SOCIAL_COMMON.allPlatforms)}</Link>
              <span className="mx-2 text-rule-strong">/</span>
              <span className="text-ink">{platformName}</span>
            </nav>
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white py-1.5 pl-1.5 pr-3 shadow-[0_1px_3px_rgba(26,26,26,0.08)]">
              <Image
                src={getPlatformLogo(slug) ?? ''}
                alt=""
                width={22}
                height={22}
                unoptimized
                className="h-[22px] w-[22px] object-contain"
              />
              <span className="text-[13px] font-semibold">{t(c.pill)}</span>
            </span>
            <h1 className="font-ibm-plex font-bold text-[40px] md:text-[56px] lg:text-[60px] leading-[1.03] tracking-[-0.02em]">
              {t(c.h1)}
            </h1>
            <p className="max-w-[540px] text-[17px] md:text-[19px] leading-[1.55] text-ink-soft">{t(c.lede)}</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <StartButton label={t(SOCIAL_COMMON.start)} />
              <span className="text-[14px] text-ink-muted">{t(SOCIAL_COMMON.reassure)}</span>
            </div>
          </div>
          <HeroScene c={c} t={t} es={es} />
        </div>
      </section>

      {c.crossLink ? (
        <section className="border-t border-rule bg-band px-[18px] md:px-10 lg:px-20 py-6">
          <p className="mx-auto max-w-[1280px] text-[16px] leading-[1.55]">
            {t(c.crossLink.line)}{' '}
            <Link href={c.crossLink.href as never} className="inline-flex items-center gap-1 font-semibold underline underline-offset-4 decoration-flame hover:text-flame">
              {t(c.crossLink.label)}
              <ArrowRight className="h-3.5 w-3.5 text-flame" aria-hidden />
            </Link>
          </p>
        </section>
      ) : null}

      {c.howTo ? <HowToBandSection h={c.howTo} t={t} /> : null}

      {/* The problem */}
      <section className="bg-ink text-white px-[18px] md:px-10 lg:px-20 py-20 md:py-24">
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          <p className="font-ibm-plex font-bold text-[32px] md:text-[44px] leading-[1.12] tracking-[-0.01em]">
            {t(c.problem.statement)}
          </p>
          <div className="flex flex-col gap-5">
            <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-white/50">
              {t(SOCIAL_COMMON.familiar)}
            </span>
            <ul className="flex flex-col gap-5">
              {c.problem.lines.map((line, i) => (
                <li key={i} className="flex gap-4 text-[18px] md:text-[19px] leading-[1.45] text-white/85">
                  <span className="mt-3 h-0.5 w-[18px] shrink-0 bg-flame" aria-hidden />
                  {t(line)}
                </li>
              ))}
            </ul>
            <p className="text-[18px] md:text-[19px] font-semibold leading-[1.45] text-[#FFB38A]">{t(c.problem.turn)}</p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="px-[18px] md:px-10 lg:px-20 py-20 md:py-28">
        <div className="mx-auto max-w-[1280px] flex flex-col gap-14">
          <div className="flex flex-col items-center gap-3 text-center">
            <h2 className="font-ibm-plex font-bold text-[32px] md:text-[44px] tracking-[-0.01em]">{t(SOCIAL_COMMON.howTitle)}</h2>
            <p className="text-[17px] md:text-[18px] text-ink-soft">{t(SOCIAL_COMMON.howSub)}</p>
          </div>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-10">
            {c.how.steps.map((step, i) => (
              <li key={i} className="flex flex-col gap-5">
                <StepScene index={i} c={c} t={t} es={es} />
                <div className="flex gap-4">
                  <span className="font-ibm-plex font-bold text-[40px] leading-none text-flame" aria-hidden>{i + 1}</span>
                  <div className="flex flex-col gap-1.5">
                    <h3 className="font-ibm-plex font-bold text-[20px]">{t(step.title)}</h3>
                    <p className="text-[15px] leading-[1.55] text-ink-soft">{t(step.body)}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Spotlights */}
      <section className="bg-band px-[18px] md:px-10 lg:px-20 py-20 md:py-28">
        <div className="mx-auto max-w-[1280px] flex flex-col gap-24 md:gap-32">
          <Spotlight
            kicker={t(c.voice.kicker)}
            title={t(c.voice.title)}
            body={t(c.voice.body)}
            bullets={[t(c.voice.bullet), t(SOCIAL_COMMON.approveEvery)]}
            visual={<VoiceVisual c={c} t={t} />}
          />
          <Spotlight
            reverse
            kicker={t(c.spotlight.kicker)}
            title={t(c.spotlight.title)}
            body={t(c.spotlight.body)}
            bullets={c.spotlight.bullets.map(t)}
            visual={<SpotlightVisual c={c} t={t} es={es} />}
          />
        </div>
      </section>

      {c.formats ? <FormatsBandSection f={c.formats} t={t} /> : null}

      {c.scheduler ? <SchedulerCompareSection s={c.scheduler} t={t} /> : null}

      {c.compare ? (
        <section className="bg-band border-t border-rule px-[18px] md:px-10 lg:px-20 py-10">
          <div className="mx-auto max-w-[1280px] flex flex-col md:flex-row items-start md:items-center justify-center gap-5 md:gap-8">
            <p className="max-w-[760px] text-[17px] leading-[1.5]">{t(c.compare.line)}</p>
            <Link href={c.compare.href as never} className={raisedButtonClass('neutral', 'md', 'shrink-0')}>
              {t(c.compare.label)}
              <ArrowRight className="h-3.5 w-3.5 text-flame" aria-hidden />
            </Link>
          </div>
        </section>
      ) : null}

      {/* Offer */}
      <section className="px-[18px] md:px-10 lg:px-20 py-20 md:py-24" style={{ background: PEACH }}>
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)] gap-10 md:gap-16 items-center">
          <div className="flex flex-col gap-1">
            <span className="font-ibm-plex font-bold text-[96px] md:text-[140px] leading-[0.9] tracking-[-0.03em]">$0</span>
            <span className="text-[18px] font-semibold">{t(SOCIAL_COMMON.offerUnit)}</span>
          </div>
          <div className="flex flex-col gap-5">
            <h2 className="font-ibm-plex font-bold text-[28px] md:text-[34px] leading-[1.15]">{t(c.offer)}</h2>
            <p className="text-[17px] md:text-[18px] leading-[1.55] text-[#3D3833]">{t(SOCIAL_COMMON.offerBody)}</p>
            <div className="flex flex-wrap items-center gap-5">
              <StartButton label={t(SOCIAL_COMMON.start)} />
              <Link href="/pricing" className="text-[15px] font-semibold underline underline-offset-4">{t(SOCIAL_COMMON.seePricing)}</Link>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-[18px] md:px-10 lg:px-20 py-20 md:py-28">
        <div className="mx-auto max-w-[1000px] flex flex-col gap-8">
          <h2 className="font-ibm-plex font-bold text-[30px] md:text-[38px]">{t(SOCIAL_COMMON.faqTitle)}</h2>
          <FaqAccordion items={c.faq.map((item) => ({
              question: t(item.q),
              answer: (
                <>
                  {t(item.a)}
                  {item.source ? (
                    <>
                      {' '}
                      <a href={item.source.href} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap underline underline-offset-4 hover:text-ink">
                        {t(SOCIAL_COMMON.source)}: {item.source.label}
                      </a>
                    </>
                  ) : null}
                </>
              ),
            }))} />
        </div>
      </section>

      <DeeperBand slug={slug} tools={tools} mcpCompare={mcpCompare} t={t} />

      <AgentLinksCard
        title={t(SOCIAL_COMMON.postFrom)}
        items={automations}
        allLabel={t(SOCIAL_COMMON.allApps)}
        alsoLabel={t(SOCIAL_COMMON.alsoWorksWith)}
        orbit={{
          hrefs: orbitMarks.map((m) => m.href),
          view: (
            <NetworkConstellation
              centre={orbitPlatformCentre(slug)}
              outer={{ marks: orbitMarks, label: orbitCopy(locale).agentsRing }}
              captions
              compact
              labelGround="bg-paper"
            />
          ),
        }}
      />

      <LandingFooter cta={{ title: t(c.final.headline), description: t(c.final.sub) }} />
    </div>
  )
}

type T = (l: L) => string

/** What each free tool's tile says, in the order `toolsForPlatform` returns them. */
const TOOL_COPY: Record<PlatformTool, { text: L; label: L }> = {
  'best-time-to-post': { text: SOCIAL_COMMON.bestTime, label: SOCIAL_COMMON.toolNames.bestTime },
  'character-counter': { text: SOCIAL_COMMON.counter, label: SOCIAL_COMMON.toolNames.counter },
  'image-size-guide': { text: SOCIAL_COMMON.imageSizes, label: SOCIAL_COMMON.toolNames.imageSizes },
  'engagement-calculator': { text: SOCIAL_COMMON.engagement, label: SOCIAL_COMMON.toolNames.engagement },
}

/**
 * The band every platform page ends its content with: the free tools that
 * exist for this platform (from `toolsForPlatform`, so only real pages), the
 * platform's section of the rules reference, and its MCP-server roundup when
 * one is published. Shared, so each page carries the same edges out.
 */
function DeeperBand({ slug, tools, mcpCompare, t }: { slug: string; tools: ToolLink[]; mcpCompare?: McpCompareLink; t: T }) {
  const kicker = 'font-mono text-[11px] font-semibold tracking-[0.12em] uppercase text-ink-muted'
  const tile = 'group flex h-full flex-col justify-between gap-4 rounded-[16px] border border-rule bg-white p-5 md:p-6 hover:border-ink transition-colors'
  const items = [
    ...tools.map((tool) => ({ key: tool.tool, href: tool.href, kicker: t(SOCIAL_COMMON.toolKicker), text: t(TOOL_COPY[tool.tool].text), label: t(TOOL_COPY[tool.tool].label) })),
    { key: 'docs', href: `/docs/platforms#${slug}`, kicker: t(SOCIAL_COMMON.docsKicker), text: t(SOCIAL_COMMON.docs), label: t(SOCIAL_COMMON.docsLabel) },
    // Where this network's refusals are explained (`troubleshooting-links.ts`).
    {
      key: 'troubleshoot',
      href: postFailureHelpPath(slug, { errorMessage: '', actionableAdvice: '' }),
      kicker: t(SOCIAL_COMMON.troubleshootKicker),
      text: t(SOCIAL_COMMON.troubleshoot),
      label: t(SOCIAL_COMMON.troubleshootLabel),
    },
  ]
  return (
    <section className="bg-band border-t border-rule px-[18px] md:px-10 lg:px-20 py-16 md:py-20">
      <div className="mx-auto max-w-[1280px] flex flex-col gap-7 md:gap-10">
        <div className="flex flex-col gap-3">
          <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-flame">{t(SOCIAL_COMMON.deeperKicker)}</span>
          <h2 className="font-ibm-plex font-bold text-[28px] md:text-[36px] leading-[1.12] tracking-[-0.01em]">{t(SOCIAL_COMMON.deeperTitle)}</h2>
        </div>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5">
          {items.map((item) => (
            <li key={item.key}>
              <Link href={item.href as never} className={tile}>
                <span className="flex flex-col gap-2">
                  <span className={kicker}>{item.kicker}</span>
                  <span className="text-[16px] leading-[1.45] font-semibold text-ink group-hover:text-flame">{item.text}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink-soft">
                  {item.label}
                  <ArrowRight className="h-3.5 w-3.5 text-flame transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {mcpCompare ? (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 md:gap-10 rounded-[16px] bg-ink p-6 md:p-8 text-white">
            <div className="flex max-w-[820px] flex-col gap-2">
              <span className="font-mono text-[11px] font-semibold tracking-[0.12em] uppercase text-white/60">{t(SOCIAL_COMMON.mcpKicker)}</span>
              <span className="font-ibm-plex font-bold text-[20px] md:text-[24px] leading-[1.25]">{mcpCompare.title}</span>
              <p className="text-[15px] leading-[1.55] text-white/80">{mcpCompare.description}</p>
            </div>
            <Link href={mcpCompare.href as never} className={raisedButtonClass('neutral', 'md', 'shrink-0 self-start md:self-center')}>
              {t(SOCIAL_COMMON.mcpLabel)}
              <ArrowRight className="h-3.5 w-3.5 text-flame" aria-hidden />
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  )
}

const FORMAT_ICONS: Record<FormatIcon, typeof Check> = {
  text: Type,
  images: Images,
  video: Clapperboard,
  document: FileText,
}

/**
 * "What you can schedule", designed as the band after the spotlights in
 * "Page - Socials · LinkedIn post scheduler v4". The prompt is real: pasted
 * into an AI app with Antwork connected, it does what it says.
 */
function FormatsBandSection({ f, t }: { f: NonNullable<SocialContent['formats']>; t: T }) {
  const sideCard = 'flex flex-col gap-2 rounded-[16px] border border-rule bg-band p-6'
  const kicker = 'font-mono text-[11px] font-semibold tracking-[0.12em] uppercase text-ink-muted'
  return (
    <section className="bg-paper px-[18px] md:px-10 lg:px-20 py-16 md:py-[104px]">
      <div className="mx-auto max-w-[1280px] flex flex-col gap-7 md:gap-12">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_460px] gap-3.5 lg:gap-20 lg:items-end">
          <div className="flex flex-col gap-3.5">
            <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-flame">{t(f.kicker)}</span>
            <h2 className="font-ibm-plex font-bold text-[30px] md:text-[44px] leading-[1.1] tracking-[-0.01em]">{t(f.title)}</h2>
          </div>
          <p className="text-[16px] md:text-[17px] leading-[1.55] text-ink-soft">{t(f.body)}</p>
        </div>

        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5">
          {f.items.map((item) => {
            const Icon = FORMAT_ICONS[item.icon]
            return (
              <li key={item.icon} className="flex flex-col gap-3 rounded-[16px] border border-rule bg-white p-5 md:p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-flame-tint" aria-hidden>
                  <Icon className="h-5 w-5 text-flame" />
                </span>
                <h3 className="font-ibm-plex font-bold text-[20px]">{t(item.title)}</h3>
                <span className="font-mono text-[12px] text-ink-muted">{t(item.limit)}</span>
                <p className="text-[15px] leading-[1.5] text-ink-soft">{t(item.body)}</p>
              </li>
            )
          })}
        </ul>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-3 md:gap-5">
          <div className="flex flex-col justify-between gap-4 rounded-[16px] bg-ink p-5 md:p-7 text-white">
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <Image src="/claude-logo.png" alt="Claude" width={20} height={20} unoptimized className="h-5 w-5 object-contain" />
                <span className="flex h-5 w-5 items-center justify-center rounded-[4px] bg-white">
                  <Image src="/mcp-clients/chatgpt-logo.png" alt="ChatGPT" width={16} height={16} unoptimized className="h-4 w-4 object-contain" />
                </span>
                <span className="font-mono text-[11px] font-semibold tracking-[0.12em] uppercase text-white/60">{t(f.prompt.label)}</span>
              </span>
              <CopyButton
                value={t(f.prompt.text)}
                label={t(SOCIAL_COMMON.copy)}
                copiedLabel={t(SOCIAL_COMMON.copied)}
                className="rounded-[6px] border border-white/20 px-2.5 py-1.5 text-white hover:border-white/50"
              />
            </div>
            <p className="text-[16px] md:text-[19px] leading-[1.5]">“{t(f.prompt.text)}”</p>
            <p className="text-[14px] leading-[1.5] text-[#FFB38A]">{t(f.prompt.note)}</p>
          </div>
          <div className="flex flex-col gap-3 md:gap-5">
            <div className={sideCard}>
              <span className={kicker}>{t(f.tool.kicker)}</span>
              <span className="font-ibm-plex font-bold text-[18px]">{t(f.tool.title)}</span>
              <p className="text-[14px] leading-[1.5] text-ink-soft">{t(f.tool.body)}</p>
              <Link href={f.tool.href as never} className="inline-flex w-fit items-center gap-1.5 text-[14px] font-semibold underline underline-offset-4 hover:text-flame">
                {t(f.tool.label)}
                <ArrowRight className="h-3.5 w-3.5 text-flame" aria-hidden />
              </Link>
            </div>
            <div className={sideCard}>
              <span className={kicker}>{t(f.after.kicker)}</span>
              <span className="font-ibm-plex font-bold text-[18px]">{t(f.after.title)}</span>
              <p className="text-[14px] leading-[1.5] text-ink-soft">{t(f.after.body)}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/**
 * "How to schedule <platform> posts", straight under the hero: a direct answer
 * a search engine can quote, then the platform's own steps (sourced) beside
 * the same job from an AI app. Plain HTML lists, so the steps read as steps.
 */
function HowToBandSection({ h, t }: { h: NonNullable<SocialContent['howTo']>; t: T }) {
  const colHead = 'font-mono text-[11px] font-semibold tracking-[0.12em] uppercase'
  const column = (title: string, steps: string[], accent: boolean, source?: { label: string; href: string }) => (
    <div className={`flex flex-col gap-4 rounded-[16px] border p-6 md:p-7 ${accent ? 'border-ink bg-white' : 'border-rule bg-paper'}`}>
      <h3 className={`${colHead} ${accent ? 'text-flame' : 'text-ink-muted'}`}>{title}</h3>
      <ol className="flex flex-col gap-3">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-[15px] leading-[1.5]">
            <span className="font-ibm-plex font-bold text-[17px] leading-[1.35] text-flame" aria-hidden>{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      {source ? (
        <a href={source.href} target="_blank" rel="noopener noreferrer" className="text-[13px] text-ink-muted underline underline-offset-4 hover:text-ink">
          {t(SOCIAL_COMMON.source)}: {source.label}
        </a>
      ) : null}
    </div>
  )
  return (
    <section className="border-t border-rule px-[18px] md:px-10 lg:px-20 py-16 md:py-24">
      <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-10 lg:gap-16">
        <div className="flex flex-col gap-4">
          <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-flame">{t(h.kicker)}</span>
          <h2 className="font-ibm-plex font-bold text-[30px] md:text-[40px] leading-[1.12] tracking-[-0.01em]">{t(h.title)}</h2>
          <p className="text-[17px] md:text-[18px] leading-[1.6] text-ink-soft">{t(h.answer)}</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {column(t(h.native.title), h.native.steps.map(t), false, h.native.source)}
          {column(t(h.antwork.title), h.antwork.steps.map(t), true)}
        </div>
      </div>
    </section>
  )
}

/**
 * "Your AI vs a classic scheduler": a three-column table on desktop that
 * stacks into one card per job on a phone, then the deeper pages to read next.
 */
function SchedulerCompareSection({ s, t }: { s: NonNullable<SocialContent['scheduler']>; t: T }) {
  const colHead = 'font-mono text-[11px] font-semibold tracking-[0.12em] uppercase'
  return (
    <section className="bg-band border-t border-rule px-[18px] md:px-10 lg:px-20 py-16 md:py-[104px]">
      <div className="mx-auto max-w-[1280px] flex flex-col gap-7 md:gap-12">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_460px] gap-3.5 lg:gap-20 lg:items-end">
          <div className="flex flex-col gap-3.5">
            <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-flame">{t(s.kicker)}</span>
            <h2 className="font-ibm-plex font-bold text-[30px] md:text-[44px] leading-[1.1] tracking-[-0.01em]">{t(s.title)}</h2>
          </div>
          <p className="text-[16px] md:text-[17px] leading-[1.55] text-ink-soft">{t(s.body)}</p>
        </div>

        <div role="table" className="flex flex-col overflow-hidden rounded-[16px] border border-rule bg-white">
          <div role="row" className="hidden md:grid grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)] gap-6 border-b border-rule px-6 py-4">
            <span role="columnheader" className={`${colHead} text-ink-muted`}>{t(s.head.task)}</span>
            <span role="columnheader" className={`${colHead} text-ink-muted`}>{t(s.head.classic)}</span>
            <span role="columnheader" className={`${colHead} text-flame`}>{t(s.head.antwork)}</span>
          </div>
          {s.rows.map((row, i) => (
            <div
              key={i}
              role="row"
              className={`grid grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)] gap-2 md:gap-6 px-5 md:px-6 py-5 ${i > 0 ? 'border-t border-rule' : ''}`}
            >
              <span role="rowheader" className="font-ibm-plex font-bold text-[17px]">{t(row.task)}</span>
              <span role="cell" className="flex flex-col gap-1 text-[15px] leading-[1.5] text-ink-muted">
                <span className={`${colHead} md:hidden`}>{t(s.head.classic)}</span>
                {t(row.classic)}
              </span>
              <span role="cell" className="flex flex-col gap-1 text-[15px] leading-[1.5]">
                <span className={`${colHead} text-flame md:hidden`}>{t(s.head.antwork)}</span>
                {t(row.antwork)}
              </span>
            </div>
          ))}
        </div>

        <ul className="flex flex-col md:flex-row flex-wrap gap-3 md:gap-x-8">
          {s.links.map((link) => (
            <li key={link.href}>
              <Link href={link.href as never} className="inline-flex items-center gap-1.5 text-[15px] font-semibold underline underline-offset-4 hover:text-flame">
                {t(link.label)}
                <ArrowRight className="h-3.5 w-3.5 text-flame" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/**
 * The site's primary button (`raisedClass`), at the large size the marketing
 * pages use.
 */
export function StartButton({ label }: { label: string }) {
  return <StartLink label={label} className={raisedButtonClass('primary', 'lg')} />
}

export function Spotlight({
  kicker,
  title,
  body,
  bullets,
  visual,
  reverse,
  link,
}: {
  kicker: string
  title: string
  body: string
  bullets: string[]
  visual: React.ReactNode
  reverse?: boolean
  /** A page that takes the spotlight further, under the bullets. */
  link?: { href: string; label: string }
}) {
  return (
    <div className={`flex flex-col gap-12 lg:gap-24 lg:items-center ${reverse ? 'lg:flex-row-reverse' : 'lg:flex-row'}`}>
      <div className="flex flex-1 flex-col gap-4">
        <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-flame">{kicker}</span>
        <h2 className="font-ibm-plex font-bold text-[30px] md:text-[40px] leading-[1.1] tracking-[-0.01em]">{title}</h2>
        <p className="text-[17px] md:text-[18px] leading-[1.6] text-ink-soft">{body}</p>
        <ul className="flex flex-col gap-2.5 pt-1">
          {bullets.map((b) => (
            <li key={b} className="flex items-center gap-2.5 text-[15px]">
              <Check className="h-4 w-4 text-flame" aria-hidden />
              {b}
            </li>
          ))}
        </ul>
        {link && (
          <Link
            href={link.href as never}
            className="inline-flex w-fit items-center gap-1.5 pt-2 text-[15px] font-semibold underline underline-offset-4 decoration-flame hover:text-flame"
          >
            {link.label}
            <ArrowRight className="h-4 w-4 text-flame" aria-hidden />
          </Link>
        )}
      </div>
      <div className="w-full lg:w-[540px] shrink-0" aria-hidden>{visual}</div>
    </div>
  )
}

export const CARD = 'rounded-[18px] bg-white shadow-[0_20px_50px_rgba(26,26,26,0.10)]'
const TILE_COLORS = ['#F2C6A8', '#C9D7E8', '#E8D3C4', '#D9D2C5', '#BFCDBA', '#E6C9C9']

function ChatBubble({ c, t, className = '' }: { c: SocialContent; t: T; className?: string }) {
  return (
    <div className={`rounded-[16px] rounded-bl-[4px] bg-ink px-4 py-3.5 text-white shadow-[0_12px_30px_rgba(26,26,26,0.2)] ${className}`}>
      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-white/60">{t(c.chat.from)}</div>
      <p className="mt-1.5 text-[14px] leading-[1.45]">{t(c.chat.msg)}</p>
    </div>
  )
}

function Toast({ c, t, className = '' }: { c: SocialContent; t: T; className?: string }) {
  return (
    <div className={`inline-flex items-center gap-2.5 rounded-full bg-white px-4 py-3 shadow-[0_10px_28px_rgba(26,26,26,0.15)] ${className}`}>
      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[#16A34A]">
        <Check className="h-3 w-3 text-white" strokeWidth={3} />
      </span>
      <span className="text-[14px] font-semibold">{t(c.scene.toast)}</span>
    </div>
  )
}

function HeroScene({ c, t, es }: { c: SocialContent; t: T; es: boolean }) {
  return (
    <div className="relative flex flex-col gap-4 lg:block lg:h-[600px]" aria-hidden>
      <ChatBubble c={c} t={t} className="lg:absolute lg:left-0 lg:top-0 lg:z-10 lg:w-[330px]" />
      <div className="lg:absolute lg:right-0 lg:top-[110px] lg:w-[560px]">
        {c.scene.kind === 'week' ? <WeekBoard c={c} t={t} es={es} /> : c.scene.kind === 'grid' ? <PhoneGrid c={c} t={t} /> : <UploadQueue c={c} t={t} es={es} />}
      </div>
      <Toast c={c} t={t} className="w-fit self-end lg:absolute lg:bottom-[24px] lg:right-[40px] lg:z-10" />
    </div>
  )
}

function WeekBoard({ c, t, es }: { c: SocialContent; t: T; es: boolean }) {
  const days = es ? ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  const slots: Record<number, number> = { 0: 0, 2: 1, 4: 2 }
  return (
    <div className={`${CARD} flex flex-col gap-3.5 p-5`}>
      <div className="flex items-center justify-between">
        <span className="font-ibm-plex text-[17px] font-bold">{t(c.scene.title)}</span>
        <span className="text-[13px] text-ink-muted">{t(c.scene.meta)}</span>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
        {days.map((d, i) => (
          <div key={d} className={`${i % 2 === 1 ? 'hidden sm:flex' : 'flex'} min-h-[220px] flex-col gap-2 rounded-[10px] bg-band px-2 py-2.5`}>
            <span className="font-mono text-[11px] font-semibold text-ink-muted">{d}</span>
            {i in slots ? (
              <div className="flex flex-col gap-2 rounded-[8px] border border-rule bg-white p-2">
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-[3px]" style={{ background: c.brand }} />
                  <span className="font-mono text-[10px] text-ink-muted">9:00</span>
                </span>
                <span className="text-[12px] leading-[1.35]">{t(c.scene.items[slots[i]])}</span>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

function PhoneGrid({ c, t }: { c: SocialContent; t: T }) {
  return (
    <div className="mx-auto w-[330px] rounded-[40px] border-[6px] border-ink bg-white px-4 pb-4 pt-5 shadow-[0_30px_70px_rgba(26,26,26,0.18)]">
      <div className="flex items-center gap-3 pb-3.5">
        <span className="h-[52px] w-[52px] rounded-full p-[3px]" style={{ background: c.brand }}>
          <span className="block h-full w-full rounded-full border-2 border-white bg-[#F3E9DD]" />
        </span>
        <span className="flex flex-col">
          <span className="text-[15px] font-semibold">{t(c.scene.title)}</span>
          <span className="text-[12px] text-ink-muted">{t(c.scene.meta)}</span>
        </span>
      </div>
      <div className="grid grid-cols-3 gap-[3px]">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="flex h-[115px] flex-col justify-end p-1.5"
            style={{ background: TILE_COLORS[i], opacity: i < 3 ? 1 : 0.55 }}
          >
            {i < 3 ? (
              <span className="inline-flex w-fit items-center gap-1 rounded-full bg-ink/80 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                <CalendarClock className="h-2.5 w-2.5" />
                {t(c.scene.items[i])}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

function UploadQueue({ c, t, es }: { c: SocialContent; t: T; es: boolean }) {
  const rows: { kind: 'Video' | 'Short'; when: string }[] = [
    { kind: 'Video', when: es ? 'Lun 17:00' : 'Mon 17:00' },
    { kind: 'Short', when: es ? 'Mié 17:00' : 'Wed 17:00' },
    { kind: 'Video', when: es ? 'Vie 17:00' : 'Fri 17:00' },
  ]
  return (
    <div className={`${CARD} flex flex-col gap-3 p-5`}>
      <span className="font-ibm-plex text-[16px] font-bold">{t(c.scene.title)}</span>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-3.5 rounded-[12px] bg-band p-2.5">
          <span className="flex h-[89px] w-[112px] shrink-0 items-center justify-center">
            <span
              className="rounded-[8px]"
              style={{ background: TILE_COLORS[i], width: r.kind === 'Short' ? 50 : 112, height: r.kind === 'Short' ? 89 : 63 }}
            />
          </span>
          <span className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold">{t(c.scene.items[i])}</span>
            <span className="flex gap-1.5">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.kind === 'Short' ? 'bg-[#FFE3E3] text-[#C40000]' : 'bg-white'}`}>
                {r.kind === 'Video' && es ? 'Vídeo' : r.kind}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-white">
                <CalendarClock className="h-2.5 w-2.5" />
                {r.when}
              </span>
            </span>
          </span>
        </div>
      ))}
    </div>
  )
}

function StepScene({ index, c, t, es }: { index: number; c: SocialContent; t: T; es: boolean }) {
  const base = 'flex h-[190px] flex-col justify-center gap-2.5 rounded-[16px] p-[18px]'
  if (index === 0) {
    return (
      <div className={`${base} bg-band`} aria-hidden>
        <div className="rounded-[14px] rounded-bl-[4px] bg-ink px-3.5 py-3 text-[14px] leading-[1.45] text-white">{t(c.how.msg)}</div>
      </div>
    )
  }
  if (index === 1) {
    return (
      <div className={`${base} bg-flame-tint`} aria-hidden>
        <div className="flex flex-col gap-2.5 rounded-[12px] bg-white p-3.5 shadow-[0_6px_16px_rgba(26,26,26,0.08)]">
          <p className="text-[13px] leading-[1.45]">{t(c.how.draft)}</p>
          <div className="flex gap-2">
            <span className="rounded-full border border-rule-strong px-3 py-1 text-[12px] font-semibold">{t(SOCIAL_COMMON.edit)}</span>
            <span className="rounded-full bg-ink px-3 py-1 text-[12px] font-semibold text-white">{t(SOCIAL_COMMON.approve)}</span>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className={`${base} bg-band`} aria-hidden>
      {[[es ? 'Mar' : 'Tue', true], [es ? 'Mié' : 'Wed', false], [es ? 'Jue' : 'Thu', true]].map(([d, on]) => (
        <div key={String(d)} className={`flex items-center gap-3 rounded-[10px] px-3 py-2 ${on ? 'bg-white' : ''}`}>
          <span className="font-mono text-[12px] font-semibold text-ink-muted">{d}</span>
          <span className="h-3 w-3 rounded-[3px]" style={{ background: on ? c.brand : '#E5E2DC' }} />
          <span className={`text-[13px] ${on ? '' : 'text-ink-muted'}`}>{on ? (es ? 'Programado' : 'Scheduled') : es ? 'Libre' : 'Free'}</span>
        </div>
      ))}
    </div>
  )
}

function VoiceVisual({ c, t }: { c: SocialContent; t: T }) {
  return (
    <div className="relative h-[340px]">
      <div className="absolute left-0 top-4 w-[78%] rotate-[-3deg] rounded-[16px] bg-white p-5 opacity-60">
        <div className="font-mono text-[11px] font-semibold text-ink-muted">{t(c.voice.pastLabel)}</div>
        <p className="mt-2.5 text-[15px] leading-[1.5]">{t(c.voice.past)}</p>
      </div>
      <div className={`absolute right-0 top-[120px] w-[82%] ${CARD} flex flex-col gap-3 p-[22px]`}>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] font-semibold text-flame">{t(c.voice.nextLabel)}</span>
          <span className="h-3.5 w-3.5 rounded-[3px]" style={{ background: c.brand }} />
        </div>
        <p className="text-[16px] leading-[1.5]">{t(c.voice.next)}</p>
        <div className="flex gap-2">
          <span className="rounded-full border border-rule-strong px-3.5 py-1.5 text-[13px] font-semibold">{t(SOCIAL_COMMON.edit)}</span>
          <span className="rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-white">{t(SOCIAL_COMMON.approve)}</span>
        </div>
      </div>
    </div>
  )
}

function SpotlightVisual({ c, t, es }: { c: SocialContent; t: T; es: boolean }) {
  switch (c.spotlight.kind) {
    case 'accounts':
      // The same card as the homepage and /socials. LinkedIn's section is
      // profile plus company Page, which the default set opens with; Facebook's
      // is about Pages, so it gets the set that leads with one.
      return <PostTo t={t} accounts={c.spotlight.accounts === 'facebook' ? HUB.fanout.facebookAccounts : undefined} />
    case 'formats':
      return (
        <div className="flex items-end gap-4">
          {[['Post', null, 250], ['Carousel', GalleryHorizontalEnd, 290], ['Reel', Clapperboard, 330], ['Story', null, 370]].map(([label, Icon, h], i) => (
            <div key={i} className="flex flex-1 flex-col justify-between rounded-[18px] p-3 shadow-[0_14px_30px_rgba(26,26,26,0.10)]" style={{ height: h as number, background: ['#F2C6A8', '#C9D7E8', '#E8D3C4', '#D8CBE6'][i] }}>
              <span className="flex justify-end">{Icon ? React.createElement(Icon as typeof Check, { className: 'h-4 w-4 text-white' }) : null}</span>
              <span className="w-fit rounded-full bg-white/90 px-2.5 py-1 text-[12px] font-semibold">{label as string}</span>
            </div>
          ))}
        </div>
      )
    case 'counting':
      return (
        <div className={`${CARD} flex flex-col gap-3.5 p-6`}>
          <p className="text-[16px] leading-[1.5]">{es ? 'Las exportaciones ya mantienen tu zona horaria. Changelog: antwork.io/changelog/october-exports-and-timezones 🎉' : 'Exports now keep your timezone. Changelog: antwork.io/changelog/october-exports-and-timezones 🎉'}</p>
          <div className="flex flex-col gap-2 border-t border-rule pt-3">
            {[[es ? 'Texto' : 'Text', es ? 'cuenta tal cual' : 'counts as written'], [es ? 'Enlace, de cualquier longitud' : 'Link, any length', es ? 'cuenta como 23' : 'counts as 23'], ['Emoji', es ? 'cuenta como 2' : 'counts as 2']].map(([a, b]) => (
              <div key={a} className="flex justify-between text-[14px]">
                <span>{a}</span>
                <span className="font-mono text-[12px] text-ink-muted">{b}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2.5 pt-2">
            <span className="h-1.5 flex-1 rounded-full bg-[#F0EBE0]"><span className="block h-1.5 w-2/5 rounded-full bg-flame" /></span>
            <span className="font-mono text-[12px] font-semibold">{es ? 'cabe' : 'fits'}</span>
          </div>
        </div>
      )
    case 'carousel':
      return (
        <div className={`${CARD} flex flex-col gap-3.5 p-[22px]`}>
          <p className="text-[15px] leading-[1.5]">{es ? 'Entre bastidores de la semana de lanzamiento. Desliza para ver la pizarra.' : 'Behind the scenes from launch week. Swipe for the whiteboard.'}</p>
          <div className="flex gap-2 overflow-hidden">
            {TILE_COLORS.slice(0, 5).map((col) => <span key={col} className="h-[150px] w-[120px] shrink-0 rounded-[12px]" style={{ background: col }} />)}
          </div>
          <span className="flex items-center gap-2 font-mono text-[12px] text-ink-muted"><Images className="h-3.5 w-3.5" />{es ? '6 fotos · 1 vídeo · vie 12:00' : '6 photos · 1 video · Fri 12:00'}</span>
        </div>
      )
    case 'boards':
      return (
        <div className={`${CARD} flex flex-col gap-2.5 p-[22px]`}>
          <span className="text-[15px] font-semibold">{es ? '¿En qué tablero va este pin?' : 'Which board should this pin go on?'}</span>
          {[[es ? 'Cenas entre semana' : 'Weeknight dinners', true], [es ? 'Repostería' : 'Baking', false], [es ? 'Batch cooking' : 'Meal prep', false]].map(([b, on]) => (
            <div key={String(b)} className={`flex items-center gap-3.5 rounded-[12px] px-3 py-2.5 ${on ? 'border border-flame bg-flame-tint' : 'bg-band'}`}>
              <span className="h-10 w-10 rounded-[8px]" style={{ background: on ? '#F2C6A8' : '#E3DAC8' }} />
              <span className="flex-1 text-[15px] font-semibold">{b as string}</span>
              {on ? <Check className="h-4 w-4 text-flame" /> : null}
            </div>
          ))}
          <span className="flex items-center gap-2 rounded-[12px] border border-rule-strong px-3 py-2.5 text-[14px] font-semibold"><Plus className="h-4 w-4" />{es ? 'Crear un tablero' : 'Create a board'}</span>
        </div>
      )
    case 'settings':
      return (
        <div className={`${CARD} flex flex-col p-[22px]`}>
          <span className="pb-2 text-[16px] font-semibold">{t(c.scene.items[1])}</span>
          {[[es ? 'Formato' : 'Format', es ? 'Short · #Shorts añadido' : 'Short · #Shorts added'], [es ? 'Visibilidad' : 'Visibility', es ? 'Pública' : 'Public'], [es ? 'Categoría' : 'Category', es ? 'Educación' : 'Education'], [es ? 'Contenido para niños' : 'Made for kids', 'No'], [es ? 'Se publica' : 'Goes live', es ? 'Mié 17:00' : 'Wed 17:00']].map(([k, val]) => (
            <div key={k} className="flex justify-between border-t border-rule py-2.5 text-[14px]">
              <span className="text-ink-muted">{k}</span>
              <span className="font-semibold">{val}</span>
            </div>
          ))}
        </div>
      )
    case 'facts':
      return (
        <div className={`${CARD} flex flex-col p-[22px]`}>
          {c.spotlight.card ? <span className="pb-2 text-[16px] font-semibold">{t(c.spotlight.card)}</span> : null}
          {(c.spotlight.rows ?? []).map((row) => (
            <div key={row.label.en} className="flex justify-between gap-6 border-t border-rule py-2.5 text-[14px]">
              <span className="shrink-0 text-ink-muted">{t(row.label)}</span>
              <span className="text-right font-semibold">{t(row.value)}</span>
            </div>
          ))}
        </div>
      )
    case 'audience':
      return (
        <div className={`${CARD} flex flex-col gap-2.5 p-[22px]`}>
          <span className="text-[16px] font-semibold">{es ? '¿Quién puede ver este vídeo?' : 'Who can see this video?'}</span>
          <span className="flex items-center justify-between rounded-[12px] border border-rule-strong px-3.5 py-3 text-[14px] text-ink-muted">
            {es ? 'Elige…' : 'Choose…'}
            <ChevronDown className="h-4 w-4" />
          </span>
          <span className="text-[12px] text-ink-muted">{es ? 'Las opciones vienen de TikTok para tu cuenta.' : 'Options come from TikTok for your account.'}</span>
          {[[es ? 'Permitir comentarios' : 'Allow comments', false], [es ? 'Promociona tu propia marca' : 'Promotes your own brand', false], [es ? 'Contenido de marca (colaboración pagada)' : 'Branded content (paid partnership)', false], [es ? 'Contenido generado por IA' : 'AI-generated content', true]].map(([k, on]) => (
            <div key={String(k)} className="flex items-center justify-between border-t border-rule py-2.5 text-[14px]">
              <span>{k as string}</span>
              <span className={`flex h-5 w-[34px] rounded-full p-0.5 ${on ? 'justify-end bg-flame' : 'bg-[#E5E2DC]'}`}><span className="h-4 w-4 rounded-full bg-white" /></span>
            </div>
          ))}
        </div>
      )
  }
}
