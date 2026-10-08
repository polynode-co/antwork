import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { ChevronDown } from 'lucide-react'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { VideoShowcase } from '@/components/landing/ai-native/video-showcase'
import { Pricing } from '@/components/landing/ai-native/pricing'
import { WallOfLove } from '@/components/landing/ai-native/wall-of-love'
import { SectionSeen } from '@/components/landing/section-seen'
import { Spotlight, StartButton } from '@/components/socials/social-page-template'
import { StepScene, TwoDrafts } from '@/components/socials/socials-hub-page'
import { PostTo } from '@/components/socials/post-to'
import { HUB, HUB_PLATFORMS } from '@/components/socials/socials-hub-content'
import { SOCIAL_COMMON, fill, type L } from '@/components/socials/socials-content'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { LANDING_V4 } from './landing-v4-content'
import { getPlatformLogo } from '@/lib/platform-utils'

/**
 * The landing page, as designed in antwork.pen ("Landing v4 — Proposal",
 * with the evidence on "Landing v4 — Evidence"). About 40% shorter than the
 * page it replaced, with the price and the demo on the first screen and pricing on
 * the second. Everything that already exists is reused rather than redrawn:
 * the demo player, the install panel, the pricing calculator and the wall.
 *
 * Rendered between the shared header and footer by the landing route.
 */
export function LandingV4({ locale }: { locale: string }) {
  const es = locale === 'es'
  const vars = { free: FREE_ACCOUNT_ALLOWANCE, price: ACCOUNT_PRICE_USD, days: MAX_SCHEDULE_DAYS }
  const t = (l: L) => fill(es ? l.es : l.en, vars)

  return (
    <>
      {/* Hero: the claim, the price beside the button, the clients people
          click, and the demo playing on the right. */}
      <section
        className="px-[18px] md:px-10 lg:px-20 pt-10 md:pt-14 pb-12 md:pb-16"
        style={{ background: 'radial-gradient(ellipse 70% 90% at 85% 45%, #FFE3D1 0%, #FDFCF9 62%)' }}
      >
        <div className="mx-auto max-w-[1280px] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_600px] gap-10 lg:gap-14 items-center">
          <div className="flex flex-col gap-6">
            <a
              href="https://www.uneed.best/tool/antwork"
              target="_blank"
              rel="noopener noreferrer"
              className="w-fit transition-transform hover:-translate-y-0.5"
              aria-label={t(LANDING_V4.awardAlt)}
            >
              <Image
                src="/uneed-product-of-the-day.png"
                alt={t(LANDING_V4.awardAlt)}
                width={639}
                height={171}
                priority
                className="w-auto h-[46px]"
              />
            </a>
            <h1 className="font-ibm-plex font-bold text-[38px] md:text-[54px] lg:text-[58px] leading-[1.03] tracking-[-0.02em]">
              {t(LANDING_V4.h1)}
            </h1>
            <p className="max-w-[560px] text-[17px] md:text-[19px] leading-[1.55] text-ink-soft">{t(LANDING_V4.lede)}</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <StartButton label={t(LANDING_V4.start)} />
              <span className="text-[14px] font-semibold text-ink">{t(LANDING_V4.price)}</span>
            </div>
            <div id="install" className="flex flex-col gap-3 pt-2 scroll-mt-24">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
                {t(LANDING_V4.worksIn)}
              </span>
              <InstallPanel mode="public" hideHeader gridClassName="grid-cols-2 sm:grid-cols-4" />
            </div>
          </div>
          <VideoShowcase embedded />
        </div>
      </section>

      {/* Publishes to: each platform links its own page, so the homepage
          passes authority to the pages written to rank. */}
      <section className="border-y border-rule bg-white px-[18px] md:px-10 lg:px-20 py-6">
        <div className="mx-auto max-w-[1280px] flex flex-col md:flex-row md:items-center gap-4 md:gap-8">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted shrink-0">
            {t(LANDING_V4.publishesTo)}
          </span>
          {/* Two even columns on a phone. `justify-between` on a wrapping row
              spread eight names into ragged rows with one stranded at the end. */}
          <ul className="grid grid-cols-2 gap-x-4 gap-y-3 sm:flex sm:flex-1 sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6">
            {HUB_PLATFORMS.map((p) => (
              <li key={p.slug}>
                <Link href={`/socials/${p.slug}` as never} className="group flex items-center gap-2">
                  {/* The real marks, in colour, from the same helper the app
                      uses next to an account. These replaced letter badges
                      ("in", "Ig", "Tk") that read as placeholders. */}
                  <Image
                    src={getPlatformLogo(p.slug) ?? ''}
                    alt=""
                    width={24}
                    height={24}
                    unoptimized
                    className="h-[24px] w-[24px] shrink-0 object-contain"
                  />
                  <span className="text-[14px] font-semibold underline decoration-rule-strong underline-offset-4 group-hover:decoration-flame">
                    {p.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How it works, then the second "Start free" */}
      <section id="how-it-works" className="scroll-mt-24 px-[18px] md:px-10 lg:px-20 py-20 md:py-24">
        <div className="mx-auto max-w-[1280px] flex flex-col gap-14">
          <div className="flex flex-col items-center gap-3 text-center">
            <h2 className="font-ibm-plex font-bold text-[32px] md:text-[44px] tracking-[-0.01em]">{t(LANDING_V4.howTitle)}</h2>
            <p className="text-[17px] md:text-[18px] text-ink-soft">{t(LANDING_V4.howSub)}</p>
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
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
            <StartButton label={t(LANDING_V4.start)} />
            <span className="text-[14px] text-ink-muted">{t(LANDING_V4.noCard)}</span>
          </div>
        </div>
      </section>

      {/* Pricing on the second screen: the real calculator, which carries its own CTA */}
      <SectionSeen section="pricing" />
      <Pricing />

      {/* Spotlights. `#features` is what the header's Features link points at. */}
      <section id="features" className="scroll-mt-24 bg-band px-[18px] md:px-10 lg:px-20 py-20 md:py-28">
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

      <WallOfLove />

      {/* FAQ */}
      <section id="faq" className="scroll-mt-24 px-[18px] md:px-10 lg:px-20 py-20 md:py-28">
        <SectionSeen section="faq" />
        <div className="mx-auto max-w-[1000px] flex flex-col gap-8">
          <h2 className="font-ibm-plex font-bold text-[30px] md:text-[38px] leading-[1.15]">{t(LANDING_V4.faqTitle)}</h2>
          <div className="flex flex-col border-t border-rule">
            {LANDING_V4.faq.map((item, i) => (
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
          <h2 className="font-ibm-plex font-bold text-[36px] md:text-[56px] leading-[1.05] tracking-[-0.02em]">{t(LANDING_V4.final.headline)}</h2>
          <p className="text-[17px] md:text-[19px] text-white/70">{t(LANDING_V4.final.sub)}</p>
          <StartButton label={t(LANDING_V4.start)} onDark />
          <span className="text-[14px] text-white/50">{t(LANDING_V4.noCard)}</span>
        </div>
      </section>
    </>
  )
}
