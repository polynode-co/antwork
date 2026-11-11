import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { getPlatformLogo } from '@/lib/platform-utils'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { CARD, PEACH, Spotlight, StartButton } from '@/components/socials/social-page-template'
import { SOCIAL_COMMON, fill, type L } from '@/components/socials/socials-content'
import { LOCAL } from './local-businesses-content'

/**
 * `/for/local-businesses` (#2726). Built from the `/socials/<platform>` page's
 * pieces (hero, problem band, how it works, spotlights, offer, FAQ) so it
 * reads as the same site, with three networks where those pages have one.
 *
 * A server component: the copy and FAQ are plain HTML for crawlers. The scenes
 * are illustrations, not data, and aria-hidden.
 */
export function LocalBusinessesPage({ locale, vars }: { locale: string; vars: Record<string, string | number> }) {
  const es = locale === 'es'
  const t = (l: L) => fill(es ? l.es : l.en, vars)
  const pad = 'px-[18px] md:px-10 lg:px-20'

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      {/* Hero */}
      <section
        className={`${pad} pt-12 md:pt-20 pb-16 md:pb-24`}
        style={{ background: `radial-gradient(ellipse 70% 90% at 85% 45%, ${PEACH} 0%, #FDFCF9 62%)` }}
      >
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_520px] gap-12 lg:gap-14 items-center">
          <div className="flex flex-col gap-7">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white py-1.5 pl-2 pr-3 shadow-[0_1px_3px_rgba(26,26,26,0.08)]">
              <span className="flex -space-x-1.5">
                {LOCAL.scene.items.map((item) => (
                  <PlatformMark key={item.platform} platform={item.platform} size={20} />
                ))}
              </span>
              <span className="text-[13px] font-semibold">{t(LOCAL.pill)}</span>
            </span>
            <h1 className="font-ibm-plex font-bold text-[40px] md:text-[56px] lg:text-[60px] leading-[1.03] tracking-[-0.02em]">
              {t(LOCAL.h1)}
            </h1>
            <p className="max-w-[560px] text-[17px] md:text-[19px] leading-[1.55] text-ink-soft">{t(LOCAL.lede)}</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <StartButton label={t(SOCIAL_COMMON.start)} />
              <span className="text-[14px] text-ink-muted">{t(SOCIAL_COMMON.reassure)}</span>
            </div>
          </div>
          <WeekCard t={t} />
        </div>
      </section>

      {/* The problem */}
      <section className={`bg-ink text-white ${pad} py-20 md:py-24`}>
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          <p className="font-ibm-plex font-bold text-[32px] md:text-[44px] leading-[1.12] tracking-[-0.01em]">
            {t(LOCAL.problem.statement)}
          </p>
          <div className="flex flex-col gap-5">
            <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-white/50">
              {t(SOCIAL_COMMON.familiar)}
            </span>
            <ul className="flex flex-col gap-5">
              {LOCAL.problem.lines.map((line, i) => (
                <li key={i} className="flex gap-4 text-[18px] md:text-[19px] leading-[1.45] text-white/85">
                  <span className="mt-3 h-0.5 w-[18px] shrink-0 bg-flame" aria-hidden />
                  {t(line)}
                </li>
              ))}
            </ul>
            <p className="text-[18px] md:text-[19px] font-semibold leading-[1.45] text-[#FFB38A]">{t(LOCAL.problem.turn)}</p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className={`${pad} py-20 md:py-28`}>
        <div className="mx-auto max-w-[1280px] flex flex-col gap-14">
          <h2 className="text-center font-ibm-plex font-bold text-[32px] md:text-[44px] tracking-[-0.01em]">{t(LOCAL.howTitle)}</h2>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-10">
            {LOCAL.how.map((step, i) => (
              <li key={i} className="flex gap-4">
                <span className="font-ibm-plex font-bold text-[40px] leading-none text-flame" aria-hidden>{i + 1}</span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="font-ibm-plex font-bold text-[20px]">{t(step.title)}</h3>
                  <p className="text-[15px] leading-[1.55] text-ink-soft">{t(step.body)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Spotlights */}
      <section className={`bg-band ${pad} py-20 md:py-28`}>
        <div className="mx-auto max-w-[1280px] flex flex-col gap-24 md:gap-32">
          <Spotlight
            kicker={t(LOCAL.google.kicker)}
            title={t(LOCAL.google.title)}
            body={t(LOCAL.google.body)}
            bullets={LOCAL.google.bullets.map(t)}
            visual={<NetworkCard platform="google_business" text={t(LOCAL.scene.items[0].text)} when={t(LOCAL.scene.items[0].when)} />}
          />
          <Spotlight
            reverse
            kicker={t(LOCAL.social.kicker)}
            title={t(LOCAL.social.title)}
            body={t(LOCAL.social.body)}
            bullets={LOCAL.social.bullets.map(t)}
            visual={
              <div className="flex flex-col gap-4">
                <NetworkCard platform="instagram" text={t(LOCAL.scene.items[1].text)} when={t(LOCAL.scene.items[1].when)} />
                <NetworkCard platform="facebook" text={t(LOCAL.scene.items[2].text)} when={t(LOCAL.scene.items[2].when)} />
              </div>
            }
          />
        </div>
      </section>

      {/* Examples */}
      <section className={`${pad} py-20 md:py-28`}>
        <div className="mx-auto max-w-[1280px] flex flex-col gap-12">
          <div className="flex flex-col items-center gap-3 text-center">
            <h2 className="font-ibm-plex font-bold text-[32px] md:text-[44px] tracking-[-0.01em]">{t(LOCAL.examplesTitle)}</h2>
            <p className="text-[17px] md:text-[18px] text-ink-soft">{t(LOCAL.examplesSub)}</p>
          </div>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {LOCAL.examples.map((ex) => (
              <li key={ex.who.en} className="flex flex-col gap-3 rounded-[14px] border border-rule bg-white p-6">
                <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.12em] text-flame">{t(ex.who)}</h3>
                <p className="text-[17px] leading-[1.5]">&ldquo;{t(ex.ask)}&rdquo;</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Offer */}
      <section className={`${pad} py-20 md:py-24`} style={{ background: PEACH }}>
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)] gap-10 md:gap-16 items-center">
          <div className="flex flex-col gap-1">
            <span className="font-ibm-plex font-bold text-[96px] md:text-[140px] leading-[0.9] tracking-[-0.03em]">$0</span>
            <span className="text-[18px] font-semibold">{t(SOCIAL_COMMON.offerUnit)}</span>
          </div>
          <div className="flex flex-col gap-5">
            <h2 className="font-ibm-plex font-bold text-[28px] md:text-[34px] leading-[1.15]">{t(LOCAL.offerTitle)}</h2>
            <p className="text-[17px] md:text-[18px] leading-[1.55] text-[#3D3833]">{t(SOCIAL_COMMON.offerBody)}</p>
            <div className="flex flex-wrap items-center gap-5">
              <StartButton label={t(SOCIAL_COMMON.start)} />
              <Link href="/pricing" className="text-[15px] font-semibold underline underline-offset-4">{t(SOCIAL_COMMON.seePricing)}</Link>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className={`${pad} py-20 md:py-28`}>
        <div className="mx-auto max-w-[1000px] flex flex-col gap-8">
          <h2 className="font-ibm-plex font-bold text-[30px] md:text-[38px]">{t(LOCAL.faqTitle)}</h2>
          <FaqAccordion items={LOCAL.faq.map((item) => ({ question: t(item.q), answer: t(item.a) }))} />
          <p className="text-[15px] text-ink-soft">
            <Link href="/socials/google-business-profile" className="font-semibold underline underline-offset-4 decoration-flame hover:text-flame">
              Google Business Profile
            </Link>
            {' · '}
            <Link href="/socials/instagram" className="font-semibold underline underline-offset-4 decoration-flame hover:text-flame">
              Instagram
            </Link>
            {' · '}
            <Link href="/socials/facebook" className="font-semibold underline underline-offset-4 decoration-flame hover:text-flame">
              Facebook
            </Link>
          </p>
        </div>
      </section>

      <LandingFooter cta={{ title: t(LOCAL.final.headline), description: t(LOCAL.final.sub) }} />
    </div>
  )
}

function PlatformMark({ platform, size }: { platform: string; size: number }) {
  return (
    <Image
      src={getPlatformLogo(platform) ?? ''}
      alt=""
      width={size}
      height={size}
      unoptimized
      className="rounded-full bg-white object-contain ring-2 ring-white"
      style={{ width: size, height: size }}
    />
  )
}

/** The hero's week: one update per network, each waiting for its time. */
function WeekCard({ t }: { t: (l: L) => string }) {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <div className={`${CARD} flex flex-col gap-3 p-5`}>
        <span className="font-ibm-plex text-[17px] font-bold">{t(LOCAL.scene.title)}</span>
        {LOCAL.scene.items.map((item) => (
          <div key={item.platform} className="flex items-center gap-3 rounded-[10px] border border-rule bg-white p-3">
            <PlatformMark platform={item.platform} size={28} />
            <span className="flex-1 text-[14px] leading-[1.35]">{t(item.text)}</span>
            <span className="font-mono text-[11px] text-ink-muted whitespace-nowrap">{t(item.when)}</span>
          </div>
        ))}
      </div>
      <span className="w-fit self-end rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-white">{t(LOCAL.scene.toast)}</span>
    </div>
  )
}

function NetworkCard({ platform, text, when }: { platform: string; text: string; when: string }) {
  return (
    <div className={`${CARD} flex items-center gap-4 p-5`}>
      <PlatformMark platform={platform} size={36} />
      <span className="flex-1 text-[16px] leading-[1.4]">{text}</span>
      <span className="font-mono text-[12px] text-ink-muted whitespace-nowrap">{when}</span>
    </div>
  )
}
