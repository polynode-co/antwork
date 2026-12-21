import React from 'react'
import Image from 'next/image'
import { Check } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { getPlatformLogo } from '@/lib/platform-utils'
import { freePlanFaq } from '@/lib/automation-pages'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { FaqAccordion, type FaqEntry } from '@/components/marketing/faq-section'
import { ConnectCta } from '@/components/automate/connect-cta'
import { CARD, PEACH, Spotlight } from './social-page-template'
import { socialsPath } from './socials-content'
import {
  ALL_AT_ONCE as C,
  ALL_AT_ONCE_PATH,
  ALL_AT_ONCE_SURFACE,
  HERO_NETWORKS,
  allAtOnceLinks,
  allAtOnceVars,
  captionLabel,
  displayName,
  heroRuleLine,
  needsLabel,
  tableNetworks,
} from './all-at-once-content'

const PAD = 'px-[18px] md:px-10 lg:px-20'
const KICKER = 'font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-flame'

/** The FAQ as the page shows it, "Is it free?" second with its link to /pricing. */
export function allAtOnceFaq(): { visible: FaqEntry[]; data: { question: string; answer: string }[] } {
  const v = allAtOnceVars()
  const free = freePlanFaq('en', 'Claude or ChatGPT')
  const [first, ...rest] = C.faq.map((f) => ({ question: f.q, answer: f.a(v) }))
  const data = [first, { question: free.question, answer: free.answer }, ...rest]
  const visible: FaqEntry[] = data.map((item, i) =>
    i === 1
      ? {
          question: free.question,
          answer: (
            <>
              {free.lead}
              <Link href="/pricing" className="font-semibold underline underline-offset-4 decoration-flame hover:text-flame">
                {free.linkText}
              </Link>
              {free.tail}
            </>
          ),
        }
      : item
  )
  return { visible, data }
}

/**
 * The `/socials/all-at-once` page, as designed in antwork.pen ("Page -
 * Socials · Post on all social media at once v1", desktop and mobile). A
 * server component: the answer, the steps, the rules table and the FAQ are
 * plain HTML for crawlers; the scenes are illustrations and aria-hidden.
 */
export function AllAtOncePage() {
  const v = allAtOnceVars()
  const links = allAtOnceLinks()
  const { visible: faq } = allAtOnceFaq()
  const connect = (client: 'claude-desktop' | 'chatgpt', look: 'button' | 'link' = 'button') => (
    <ConnectCta
      client={client}
      label={client === 'chatgpt' ? C.alt : C.cta}
      copiedLabel={client === 'chatgpt' ? C.altCopied : C.ctaCopied}
      surface={ALL_AT_ONCE_SURFACE}
      page={ALL_AT_ONCE_PATH}
      size="lg"
      look={look}
    />
  )

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      {/* Hero: the query as the H1, the answer in the first paragraph. */}
      <section
        className={`${PAD} pt-8 md:pt-14 pb-14 md:pb-20`}
        style={{ background: `radial-gradient(ellipse 70% 90% at 85% 45%, ${PEACH} 0%, #FDFCF9 62%)` }}
      >
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_600px] gap-10 lg:gap-14 items-center">
          <div className="flex flex-col gap-6">
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px]">
              <Link href="/socials" className="font-semibold text-ink-muted hover:text-ink">Socials</Link>
              <span className="text-ink-muted" aria-hidden>/</span>
              <span className="font-semibold" aria-current="page">{C.crumbShort}</span>
            </nav>
            <h1 className="font-ibm-plex font-bold text-[38px] md:text-[52px] lg:text-[60px] leading-[1.03] tracking-[-0.02em]">
              {C.h1}
            </h1>
            <p className="max-w-[580px] text-[17px] md:text-[19px] leading-[1.55] text-ink-soft">{C.answer(v)}</p>
            <div className="flex flex-col items-start gap-3.5 sm:flex-row sm:items-center sm:gap-5">
              {connect('claude-desktop')}
              {connect('chatgpt', 'link')}
            </div>
            <span className="text-[14px] text-ink-muted">{C.fine(v)}</span>
          </div>
          <HeroScene />
        </div>
      </section>

      {/* Steps */}
      <section className={`${PAD} py-14 md:py-24`}>
        <div className="mx-auto max-w-[1280px] flex flex-col gap-8 md:gap-12">
          <h2 className="font-ibm-plex font-bold text-[30px] md:text-[44px] tracking-[-0.01em]">{C.stepsTitle}</h2>
          <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 md:gap-10">
            {C.steps.map((step, i) => (
              <li key={step.title} className="flex gap-3.5">
                <span className="font-ibm-plex font-bold text-[40px] leading-none text-flame" aria-hidden>{i + 1}</span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="font-ibm-plex font-bold text-[20px]">{step.title}</h3>
                  <p className="text-[15px] leading-[1.55] text-ink-soft">{step.body(v)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* What each network needs, from the platform rules */}
      <section className={`bg-band ${PAD} py-14 md:py-24`}>
        <div className="mx-auto max-w-[1280px] flex flex-col gap-5 md:gap-8">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:gap-16">
            <div className="flex flex-1 flex-col gap-3">
              <span className={KICKER}>{C.rules.kicker}</span>
              <h2 className="font-ibm-plex font-bold text-[30px] md:text-[40px] leading-[1.1] tracking-[-0.01em]">{C.rules.title(v)}</h2>
            </div>
            <p className="lg:max-w-[520px] text-[15px] md:text-[16px] leading-[1.55] text-ink-soft">{C.rules.body}</p>
          </div>
          <div className="overflow-hidden rounded-[14px] border border-rule bg-white">
            <table className="w-full text-left">
              <thead className="bg-[#F4F1EA]">
                <tr className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  <th scope="col" className="px-3.5 md:px-6 py-3.5 w-[30%] md:w-[25%]">{C.rules.head.network}</th>
                  <th scope="col" className="px-3.5 md:px-6 py-3.5">{C.rules.head.needs}</th>
                  <th scope="col" className="px-3.5 md:px-6 py-3.5 w-[22%]">{C.rules.head.limit}</th>
                </tr>
              </thead>
              <tbody>
                {tableNetworks().map((p, i) => (
                  <tr key={p} className={i % 2 ? 'bg-[#FBFAF7]' : 'bg-white'}>
                    <th scope="row" className="px-3.5 md:px-6 py-3 text-[13px] md:text-[15px] font-semibold">
                      <Link href={socialsPath(p) as never} className="hover:text-flame">{displayName(p)}</Link>
                    </th>
                    <td className="px-3.5 md:px-6 py-3 text-[13px] md:text-[15px]">{needsLabel(p)}</td>
                    <td className="px-3.5 md:px-6 py-3 font-mono text-[12px] md:text-[14px]">{captionLabel(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[13px] text-ink-muted">{C.rules.note}</p>
        </div>
      </section>

      {/* A version per network */}
      <section className={`${PAD} py-14 md:py-28`}>
        <div className="mx-auto max-w-[1280px]">
          <Spotlight
            kicker={C.spotlight.kicker}
            title={C.spotlight.title}
            body={C.spotlight.body}
            bullets={C.spotlight.bullets}
            visual={
              <div className="flex flex-col gap-3.5">
                {C.spotlight.cards.map((card) => (
                  <div key={card.platform} className={`${CARD} flex items-center gap-4 p-5`}>
                    <Mark platform={card.platform} size={36} />
                    <span className="flex flex-1 flex-col gap-1">
                      <span className="text-[15px] leading-[1.4]">{C.scene.captions[card.platform]}</span>
                      <span className={`font-mono text-[12px] ${card.warn ? 'text-[#B45309]' : 'text-ink-muted'}`}>{card.status}</span>
                    </span>
                  </div>
                ))}
              </div>
            }
          />
        </div>
      </section>

      {/* FAQ and the onward links */}
      <section className={`${PAD} py-14 md:py-24`}>
        <div className="mx-auto max-w-[1000px] flex flex-col gap-8">
          <h2 className="font-ibm-plex font-bold text-[28px] md:text-[38px]">{C.faqTitle}</h2>
          <FaqAccordion items={faq} />
          <LinkRow label={C.linksAi} links={links.ai} />
          <LinkRow label={C.linksNetworks} links={links.networks} />
        </div>
      </section>

      <LandingFooter cta={{ title: C.final.headline, description: C.final.sub, action: connect('claude-desktop') }} />
    </div>
  )
}

function Mark({ platform, size }: { platform: string; size: number }) {
  return (
    <Image
      src={getPlatformLogo(platform) ?? ''}
      alt=""
      width={size}
      height={size}
      unoptimized
      className="shrink-0 rounded-full bg-white object-contain"
      style={{ width: size, height: size }}
    />
  )
}

function LinkRow({ label, links }: { label: string; links: { href: string; label: string }[] }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">{label}</span>
      <p className="text-[15px] leading-[1.7]">
        {links.map((link, i) => (
          <React.Fragment key={link.href}>
            {i > 0 && ' · '}
            <Link href={link.href as never} className="font-semibold underline underline-offset-4 decoration-flame hover:text-flame">
              {link.label}
            </Link>
          </React.Fragment>
        ))}
      </p>
    </div>
  )
}

/** The request in the chat, and the one clip in a version per network. */
function HeroScene() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <div className="w-full md:max-w-[420px] rounded-[16px] rounded-bl-[4px] bg-ink px-4 py-3.5 text-white shadow-[0_12px_30px_rgba(26,26,26,0.2)]">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-white/60">{C.scene.from}</div>
        <p className="mt-1.5 text-[14px] leading-[1.45]">{C.scene.msg}</p>
      </div>
      <div className={`${CARD} flex flex-col gap-2.5 p-4 md:p-5`}>
        <div className="flex items-center justify-between">
          <span className="font-ibm-plex text-[17px] font-bold">{C.scene.title}</span>
          <span className="text-[13px] text-ink-muted">{C.scene.meta}</span>
        </div>
        {HERO_NETWORKS.map((p) => (
          <div key={p} className="flex items-center gap-3 rounded-[10px] border border-rule bg-white p-3">
            <Mark platform={p} size={28} />
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-[13px] font-semibold">{C.scene.labels[p]}</span>
              <span className="text-[13px] leading-[1.35] text-ink-soft">{C.scene.captions[p]}</span>
              <span className="hidden sm:block font-mono text-[11px] text-ink-muted">{heroRuleLine(p)}</span>
            </span>
            <span className="hidden sm:inline rounded-full bg-[#EAF6EE] px-2.5 py-1 text-[11px] font-semibold text-[#15803D]">
              {C.scene.status}
            </span>
          </div>
        ))}
      </div>
      <span className="inline-flex w-fit items-center gap-2.5 rounded-full bg-white px-4 py-3 shadow-[0_10px_28px_rgba(26,26,26,0.15)]">
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[#16A34A]">
          <Check className="h-3 w-3 text-white" strokeWidth={3} />
        </span>
        <span className="text-[14px] font-semibold">{C.scene.toast}</span>
      </span>
    </div>
  )
}
