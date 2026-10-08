import React from 'react'
import Image from 'next/image'
import { getPlatformLogo } from '@/lib/platform-utils'
import { Link } from '@/i18n/routing'
import { ArrowRight, Check, ChevronDown } from 'lucide-react'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { CARD, PEACH, Spotlight, StartButton } from './social-page-template'
import { SOCIAL_COMMON, fill, type L } from './socials-content'
import { HUB, HUB_PLATFORMS, HUB_WEEK } from './socials-hub-content'

/**
 * The `/socials` hub, as designed in antwork.pen ("Page - Socials (hub) v3").
 * The same arc and section shapes as the platform pages, with a directory of
 * the eight platforms under the hero, because routing a reader to the right
 * platform page is the hub's first job.
 *
 * A server component, like the platform template it borrows its pieces from.
 */

export interface HubAgent {
  client: string
  name: string
  href: string
}

interface SocialsHubPageProps {
  locale: string
  /** Numbers the copy refers to, read from code by the route. */
  vars: Record<string, string | number>
  /** The MCP clients that can drive these platforms, for the onward row. */
  agents: HubAgent[]
}

export function SocialsHubPage({ locale, vars, agents }: SocialsHubPageProps) {
  const es = locale === 'es'
  const t = (l: L) => fill(es ? l.es : l.en, vars)

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      {/* Hero */}
      <section
        className="px-[18px] md:px-10 lg:px-20 pt-12 md:pt-20 pb-12 md:pb-16"
        style={{ background: `radial-gradient(ellipse 70% 90% at 85% 45%, ${PEACH} 0%, #FDFCF9 62%)` }}
      >
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_600px] gap-12 lg:gap-14 items-center">
          <div className="flex flex-col gap-7">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white py-1.5 pl-2 pr-3 shadow-[0_1px_3px_rgba(26,26,26,0.08)]">
              <span className="flex" aria-hidden>
                {['#0A66C2', '#E1306C', '#111111', '#FF0000'].map((c) => (
                  <span key={c} className="-ml-1 first:ml-0 h-3.5 w-3.5 rounded-full border-2 border-white" style={{ background: c }} />
                ))}
              </span>
              <span className="text-[13px] font-semibold">{t(HUB.pill)}</span>
            </span>
            <h1 className="font-ibm-plex font-bold text-[40px] md:text-[56px] lg:text-[60px] leading-[1.03] tracking-[-0.02em]">
              {t(HUB.h1)}
            </h1>
            <p className="max-w-[540px] text-[17px] md:text-[19px] leading-[1.55] text-ink-soft">{t(HUB.lede)}</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <StartButton label={t(SOCIAL_COMMON.start)} />
              <span className="text-[14px] text-ink-muted">{t(SOCIAL_COMMON.reassure)}</span>
            </div>
          </div>
          <HeroScene t={t} />
        </div>
      </section>

      {/* Directory */}
      <section className="px-[18px] md:px-10 lg:px-20 pt-8 pb-20 md:pb-28">
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-10 lg:gap-20">
          <div className="flex flex-col gap-4">
            <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-flame">{t(HUB.directory.kicker)}</span>
            <h2 className="font-ibm-plex font-bold text-[34px] md:text-[44px] leading-[1.05] tracking-[-0.01em]">{t(HUB.directory.title)}</h2>
            <p className="text-[17px] leading-[1.55] text-ink-soft">{t(HUB.directory.body)}</p>
          </div>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-12">
            {HUB_PLATFORMS.map((p) => (
              <li key={p.slug}>
                <Link href={`/socials/${p.slug}` as never} className="group flex items-center gap-[18px] border-t border-rule-strong py-6">
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-ibm-plex text-[15px] font-bold text-white"
                    style={{ background: p.brand }}
                    aria-hidden
                  >
                    {p.mark}
                  </span>
                  <span className="flex flex-1 flex-col gap-1">
                    <span className="font-ibm-plex text-[22px] md:text-[24px] font-bold tracking-[-0.01em] group-hover:text-flame">{p.name}</span>
                    <span className="text-[15px] text-ink-soft">{t(p.line)}</span>
                  </span>
                  <ArrowRight className="h-5 w-5 shrink-0 text-flame transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The problem */}
      <section className="bg-ink text-white px-[18px] md:px-10 lg:px-20 py-20 md:py-24">
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          <p className="font-ibm-plex font-bold text-[32px] md:text-[44px] leading-[1.12] tracking-[-0.01em]">{t(HUB.problem.statement)}</p>
          <div className="flex flex-col gap-5">
            <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-white/50">{t(SOCIAL_COMMON.familiar)}</span>
            <ul className="flex flex-col gap-5">
              {HUB.problem.lines.map((line, i) => (
                <li key={i} className="flex gap-4 text-[18px] md:text-[19px] leading-[1.45] text-white/85">
                  <span className="mt-3 h-0.5 w-[18px] shrink-0 bg-flame" aria-hidden />
                  {t(line)}
                </li>
              ))}
            </ul>
            <p className="text-[18px] md:text-[19px] font-semibold leading-[1.45] text-[#FFB38A]">{t(HUB.problem.turn)}</p>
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
            {HUB.how.steps.map((step, i) => (
              <li key={i} className="flex flex-col gap-5">
                <StepScene index={i} t={t} es={es} />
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
            kicker={t(HUB.voice.kicker)}
            title={t(HUB.voice.title)}
            body={t(HUB.voice.body)}
            bullets={[t(HUB.voice.bullet), t(SOCIAL_COMMON.approveEvery)]}
            visual={<TwoDrafts t={t} />}
          />
          <Spotlight
            reverse
            kicker={t(HUB.fanout.kicker)}
            title={t(HUB.fanout.title)}
            body={t(HUB.fanout.body)}
            bullets={HUB.fanout.bullets.map(t)}
            visual={<PostTo t={t} />}
          />
        </div>
      </section>

      {/* Compared */}
      <section className="bg-band border-t border-rule px-[18px] md:px-10 lg:px-20 py-10">
        <div className="mx-auto max-w-[1280px] flex flex-col md:flex-row items-start md:items-center justify-center gap-5 md:gap-8">
          <p className="max-w-[740px] text-[17px] leading-[1.5]">{t(HUB.compare.line)}</p>
          <div className="flex flex-wrap gap-3">
            {HUB.compare.links.map((l) => (
              <Link key={l.href} href={l.href as never} className={raisedButtonClass('neutral', 'md', 'shrink-0')}>
                {t(l.label)}
                <ArrowRight className="h-3.5 w-3.5 text-flame" aria-hidden />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Offer */}
      <section className="px-[18px] md:px-10 lg:px-20 py-20 md:py-24" style={{ background: PEACH }}>
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)] gap-10 md:gap-16 items-center">
          <div className="flex flex-col gap-1">
            <span className="font-ibm-plex font-bold text-[96px] md:text-[140px] leading-[0.9] tracking-[-0.03em]">$0</span>
            <span className="text-[18px] font-semibold">{t(SOCIAL_COMMON.offerUnit)}</span>
          </div>
          <div className="flex flex-col gap-5">
            <h2 className="font-ibm-plex font-bold text-[28px] md:text-[34px] leading-[1.15]">{t(HUB.offer)}</h2>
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
          <h2 className="font-ibm-plex font-bold text-[30px] md:text-[38px]">{t(HUB.faqTitle)}</h2>
          <div className="flex flex-col border-t border-rule">
            {HUB.faq.map((item, i) => (
              <details key={i} className="group border-b border-rule py-5" open={i === 0}>
                <summary className="flex cursor-pointer list-none items-start justify-between gap-6 text-[17px] md:text-[18px] font-semibold">
                  {t(item.q)}
                  <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mt-3 max-w-[760px] text-[15.5px] leading-[1.65] text-ink-soft">{t(item.a)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="bg-ink text-white px-[18px] md:px-10 lg:px-20 py-24 md:py-28">
        <div className="mx-auto max-w-[1280px] flex flex-col items-center gap-7 text-center">
          <h2 className="font-ibm-plex font-bold text-[36px] md:text-[56px] leading-[1.05] tracking-[-0.02em]">{t(HUB.final.headline)}</h2>
          <p className="text-[17px] md:text-[19px] text-white/70">{t(HUB.final.sub)}</p>
          <StartButton label={t(SOCIAL_COMMON.start)} onDark />
          <span className="text-[14px] text-white/50">{t(SOCIAL_COMMON.reassure)}</span>
        </div>
      </section>

      {/* Onward: the agents that drive these platforms, and the rest of the site */}
      <section className="px-[18px] md:px-10 lg:px-20 py-10 border-b border-rule">
        <div className="mx-auto max-w-[1280px] flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <span className="text-[14px] font-semibold">{t(HUB.scheduleFrom)}</span>
            {agents.map((a) => (
              <Link key={a.client} href={a.href as never} className="text-[14px] text-ink-soft underline underline-offset-4 hover:text-ink">
                {a.name}
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <span className="text-[14px] font-semibold">{t(HUB.keepGoing)}</span>
            <Link href="/automate" className="text-[14px] text-ink-soft underline underline-offset-4 hover:text-ink">{t(HUB.onward.automate)}</Link>
            <Link href="/docs/mcp" className="text-[14px] text-ink-soft underline underline-offset-4 hover:text-ink">{t(HUB.onward.docs)}</Link>
            <Link href="/docs/skills" className="text-[14px] text-ink-soft underline underline-offset-4 hover:text-ink">{t(HUB.onward.skills)}</Link>
            <Link href="/pricing" className="text-[14px] text-ink-soft underline underline-offset-4 hover:text-ink">{t(HUB.onward.pricing)}</Link>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  )
}

export type T = (l: L) => string

function HeroScene({ t }: { t: T }) {
  return (
    <div className="relative flex flex-col gap-4 lg:block lg:h-[440px]" aria-hidden>
      <div className="rounded-[16px] rounded-bl-[4px] bg-ink px-4 py-3.5 text-white shadow-[0_12px_30px_rgba(26,26,26,0.2)] lg:absolute lg:left-0 lg:top-0 lg:z-10 lg:w-[330px]">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-white/60">{t(HUB.chatFrom)}</div>
        <p className="mt-1.5 text-[14px] leading-[1.45]">{t(HUB.chat)}</p>
      </div>
      <div className={`${CARD} flex flex-col gap-3.5 p-5 lg:absolute lg:right-0 lg:top-[120px] lg:w-[560px]`}>
        <div className="flex items-center justify-between">
          <span className="font-ibm-plex text-[17px] font-bold">{t(HUB.boardTitle)}</span>
          <span className="text-[13px] text-ink-muted">{t(HUB.boardMeta)}</span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {HUB_WEEK.map((d, i) => (
            <div key={d.day.en} className={`${i > 2 ? 'hidden sm:flex' : 'flex'} min-h-[200px] flex-col gap-2 rounded-[10px] bg-band px-1.5 py-2.5`}>
              <span className="px-0.5 font-mono text-[11px] font-semibold text-ink-muted">{t(d.day)}</span>
              {d.posts.map((p, i) => (
                <div key={i} className="flex flex-col gap-1.5 rounded-[8px] border border-rule bg-white p-2">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.brand }} />
                    <span className="font-mono text-[10px] text-ink-muted">{p.time}</span>
                  </span>
                  <span className="text-[11.5px] leading-[1.3]">{t(p.text)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="inline-flex w-fit items-center gap-2.5 self-end rounded-full bg-white px-4 py-3 shadow-[0_10px_28px_rgba(26,26,26,0.15)] lg:absolute lg:bottom-0 lg:right-[40px] lg:z-10">
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[#16A34A]">
          <Check className="h-3 w-3 text-white" strokeWidth={3} />
        </span>
        <span className="text-[14px] font-semibold">{t(HUB.toast)}</span>
      </div>
    </div>
  )
}

export function StepScene({ index, t, es }: { index: number; t: T; es: boolean }) {
  const base = 'flex h-[190px] flex-col justify-center gap-2.5 rounded-[16px] p-[18px]'
  if (index === 0) {
    return (
      <div className={`${base} bg-band`} aria-hidden>
        <div className="rounded-[14px] rounded-bl-[4px] bg-ink px-3.5 py-3 text-[14px] leading-[1.45] text-white">{t(HUB.how.msg)}</div>
      </div>
    )
  }
  if (index === 1) {
    return (
      <div className={`${base} bg-flame-tint`} aria-hidden>
        <div className="flex flex-col gap-2.5 rounded-[12px] bg-white p-3.5 shadow-[0_6px_16px_rgba(26,26,26,0.08)]">
          <p className="text-[13px] leading-[1.45]">{t(HUB.how.draft)}</p>
          <div className="flex gap-2">
            <span className="rounded-full border border-rule-strong px-3 py-1 text-[12px] font-semibold">{t(SOCIAL_COMMON.edit)}</span>
            <span className="rounded-full bg-ink px-3 py-1 text-[12px] font-semibold text-white">{t(SOCIAL_COMMON.approve)}</span>
          </div>
        </div>
      </div>
    )
  }
  const rows: [string, string | null, string][] = [
    [es ? 'Mar' : 'Tue', '#0A66C2', '9:00'],
    [es ? 'Mié' : 'Wed', null, ''],
    [es ? 'Jue' : 'Thu', '#E1306C', '18:00'],
  ]
  return (
    <div className={`${base} bg-band`} aria-hidden>
      {rows.map(([d, color, time]) => (
        <div key={d} className={`flex items-center gap-3 rounded-[10px] px-3 py-2 ${color ? 'bg-white' : ''}`}>
          <span className="font-mono text-[12px] font-semibold text-ink-muted">{d}</span>
          <span className="h-3 w-3 rounded-[3px]" style={{ background: color ?? '#E5E2DC' }} />
          <span className={`text-[13px] ${color ? '' : 'text-ink-muted'}`}>
            {color ? `${es ? 'Programado' : 'Scheduled'} ${time}` : es ? 'Libre' : 'Free'}
          </span>
        </div>
      ))}
    </div>
  )
}

export function TwoDrafts({ t }: { t: T }) {
  return (
    <div className="relative h-[340px]">
      <div className="absolute left-0 top-4 w-[78%] rotate-[-3deg] rounded-[16px] bg-white p-5 opacity-60">
        <div className="font-mono text-[11px] font-semibold text-ink-muted">{t(HUB.voice.firstLabel)}</div>
        <p className="mt-2.5 text-[15px] leading-[1.5]">{t(HUB.voice.first)}</p>
      </div>
      <div className={`absolute right-0 top-[130px] w-[82%] ${CARD} flex flex-col gap-3 p-[22px]`}>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] font-semibold text-flame">{t(HUB.voice.secondLabel)}</span>
          <span className="h-3.5 w-3.5 rounded-[3px] bg-ink" />
        </div>
        <p className="text-[16px] leading-[1.5]">{t(HUB.voice.second)}</p>
        <div className="flex gap-2">
          <span className="rounded-full border border-rule-strong px-3.5 py-1.5 text-[13px] font-semibold">{t(SOCIAL_COMMON.edit)}</span>
          <span className="rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-white">{t(SOCIAL_COMMON.approve)}</span>
        </div>
      </div>
    </div>
  )
}

export function PostTo({ t }: { t: T }) {
  return (
    <div className={`${CARD} flex flex-col gap-2.5 p-[22px]`}>
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">{t(SOCIAL_COMMON.postTo)}</span>
      {HUB.fanout.accounts.map((a, i) => (
        <div key={i} className={`flex items-center gap-3.5 rounded-[12px] px-3.5 py-3 border ${a.on ? 'border-flame bg-flame-tint' : 'border-transparent bg-band'}`}>
          {/* Avatar, with the platform's own mark in the corner: a person is
              round, a company is square, the way the platforms draw them. */}
          <span className="relative h-[38px] w-[38px] shrink-0">
            <span
              className={`flex h-full w-full items-center justify-center font-ibm-plex text-[13px] font-bold ${
                a.kind === 'person' ? 'rounded-full bg-[#E8D3BF] text-ink' : 'rounded-[9px] bg-[#1F3A5F] text-white'
              }`}
              aria-hidden
            >
              {a.initials}
            </span>
            <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white ring-2 ring-white">
              <Image src={getPlatformLogo(a.platform) ?? ''} alt="" width={16} height={16} unoptimized className="h-4 w-4 object-contain" />
            </span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[15px] font-semibold">{a.name}</span>
            <span className="truncate text-[12.5px] text-ink-muted">{t(a.sub)}</span>
          </span>
          <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] ${a.on ? 'bg-flame' : 'border border-rule-strong bg-white'}`}>
            {a.on ? <Check className="h-3.5 w-3.5 text-white" /> : null}
          </span>
        </div>
      ))}
    </div>
  )
}
