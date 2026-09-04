'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowDown, Play, Calendar, Check, Sparkles, TrendingUp } from 'lucide-react'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { Link } from '@/i18n/routing'
import { PostsToGrid } from './posts-to-grid'
import { raisedClass } from '@/components/ui/raised-button'
import { requestDemo } from './demo-video'

/**
 * Decorative floating cards anchored to the hero's outer margins.
 * Brutalist raised style (hard offset shadow) to match the CTAs / grids,
 * each tilted a few degrees and drifting via the `hero-float` keyframe.
 * Sits behind the central column (-z-10) and only shows from xl up so it
 * never crowds the install / posts grids. Purely ornamental → aria-hidden.
 */
function HeroDecoCard({
  position,
  rotate,
  delay,
  children,
}: {
  position: string
  rotate: number
  delay: number
  children: React.ReactNode
}) {
  return (
    <div
      className={`absolute animate-hero-float ${position}`}
      style={{ ['--float-rot' as string]: `${rotate}deg`, animationDelay: `${delay}s` }}
    >
      <div className="flex items-center gap-2.5 border-[1.5px] border-[#1A1A1A] bg-[#FDFCF9] px-4 py-3 shadow-[0_3px_0_0_#525252]">
        {children}
      </div>
    </div>
  )
}

/**
 * Faint square grid behind the whole hero, masked to fade out at the edges
 * so it stays subtle. Sits below the floating cards (-z-20).
 */
function HeroGrid() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-20"
      style={{
        backgroundImage:
          'linear-gradient(to right, rgba(26,26,26,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(26,26,26,0.045) 1px, transparent 1px)',
        backgroundSize: '56px 56px',
        maskImage:
          'radial-gradient(ellipse 85% 75% at 50% 45%, #000 35%, transparent 100%)',
        WebkitMaskImage:
          'radial-gradient(ellipse 85% 75% at 50% 45%, #000 35%, transparent 100%)',
      }}
    />
  )
}

function HeroDecorations() {
  const t = useTranslations('aiNative.hero')
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden xl:block"
    >
      {/* Top-left — scheduled */}
      <HeroDecoCard position="top-[14%] left-[3%]" rotate={-5} delay={0}>
        <span className="flex h-7 w-7 items-center justify-center border-[1.5px] border-[#1A1A1A] bg-[#FFF1E8]">
          <Calendar className="h-3.5 w-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
        </span>
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {t('decoScheduled')}
        </span>
      </HeroDecoCard>

      {/* Top-right — posted to LinkedIn */}
      <HeroDecoCard position="top-[12%] right-[3%]" rotate={5} delay={1.4}>
        <Image
          src="/linkedin-logo.svg"
          alt=""
          width={26}
          height={26}
          unoptimized
          className="h-[26px] w-[26px] object-contain"
        />
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {t('decoPosted')}
        </span>
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#16A34A]">
          <Check className="h-3 w-3 text-white" strokeWidth={3} />
        </span>
      </HeroDecoCard>

      {/* Bottom-left — impressions */}
      <HeroDecoCard position="bottom-[14%] left-[4%]" rotate={4} delay={2.2}>
        <span className="flex h-7 w-7 items-center justify-center border-[1.5px] border-[#1A1A1A] bg-[#FFF1E8]">
          <TrendingUp className="h-3.5 w-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
        </span>
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {t('decoImpressions')}
        </span>
      </HeroDecoCard>

      {/* Bottom-right — drafted by AI */}
      <HeroDecoCard position="bottom-[16%] right-[4%]" rotate={-4} delay={0.7}>
        <Sparkles className="h-4 w-4 text-[#FF6D1F]" strokeWidth={2.5} />
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {t('decoDrafted')}
        </span>
      </HeroDecoCard>
    </div>
  )
}

export function Hero() {
  const t = useTranslations('aiNative.hero')
  const headlineLines = t('headline').split('\n')
  const subheadLines = t('subhead').split('\n')

  return (
    <section className="relative isolate mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 flex flex-col items-center gap-6 md:gap-8 min-h-[calc(100svh-73px)] py-10 md:py-12 justify-center">
      <HeroGrid />
      <HeroDecorations />

      {/* Uneed award — self-hosted so it survives the badge host going away,
          linking back to the listing.

          One badge, not the pair it briefly was: two rows of laurels above the
          headline read as decoration rather than proof, and the weekly win says
          nothing the daily one does not. Sized by height so the art keeps its
          own aspect. */}
      <a
        href="https://www.uneed.best/tool/antwork"
        target="_blank"
        rel="noopener noreferrer"
        className="transition-transform hover:-translate-y-0.5"
        aria-label={t('awardAlt')}
      >
        <Image
          src="/uneed-product-of-the-day.png"
          alt={t('awardAlt')}
          width={639}
          height={171}
          priority
          className="w-auto h-[51px] md:h-[58px]"
        />
      </a>

      {/* Headline */}
      <h1 className="font-semibold text-[#1A1A1A] text-center text-[36px] sm:text-[52px] md:text-[60px] lg:text-[68px] leading-[1.02] tracking-[-0.025em] max-w-[1100px]">
        {headlineLines.map((line, i) => (
          <React.Fragment key={i}>
            {line}
            {i < headlineLines.length - 1 && (
              <>
                {' '}
                <br className="hidden sm:block" />
              </>
            )}
          </React.Fragment>
        ))}
      </h1>

      {/* Subhead */}
      <p className="font-sans text-[#555555] text-center text-[15px] md:text-[16px] leading-[1.55] max-w-[640px]">
        {subheadLines.map((line, i) => (
          <React.Fragment key={i}>
            {line}
            {i < subheadLines.length - 1 && ' '}
          </React.Fragment>
        ))}
      </p>

      {/* CTAs */}
      <div className="flex flex-col sm:flex-row items-center gap-3.5">
        <Link
          href="/login"
          className={raisedClass(
            'primary',
            'gap-2.5 px-7 py-3.5 font-sans text-[15px] font-semibold'
          )}
        >
          {t('ctaStartFree')}
          <ArrowRight className="w-4 h-4" />
        </Link>
        {/* The href is the no-JS fallback. With JS the player scrolls itself
            into view and, since this is a click, is allowed to turn the sound
            on: the narration is the point of pressing "see demo". */}
        <a
          href="#demo"
          onClick={(e) => {
            e.preventDefault()
            requestDemo({ at: 0, sound: true })
          }}
          className={raisedClass(
            'neutral',
            'gap-2.5 px-7 py-3.5 font-sans text-[15px] font-semibold'
          )}
        >
          <Play className="w-4 h-4 fill-current" />
          {t('ctaWatchDemo')}
        </a>
      </div>

      {/* Side-by-side: AI clients (interactive) → social platforms (decorative).
          Stacks on mobile, splits horizontally from md up. */}
      <div
        id="install"
        className="w-full max-w-[1200px] mt-2 scroll-mt-24 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-start gap-6 md:gap-4"
      >
        {/* LEFT — Install grid */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2.5 self-center md:self-start">
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
              {t('pickLabel')}
            </span>
            <ArrowDown
              className="w-3.5 h-3.5 text-[#FF6D1F] animate-bounce"
              strokeWidth={2.5}
            />
          </div>
          <InstallPanel
            mode="public"
            hideHeader
            gridClassName="grid-cols-2"
          />
        </div>

        {/* CENTER — flow connector */}
        <div className="hidden md:flex flex-col items-center justify-center self-stretch px-2 pt-9">
          <div
            className={raisedClass(
              'primary',
              'justify-center w-10 h-10 rounded-full'
            )}
          >
            <ArrowRight className="w-4 h-4 mx-auto" strokeWidth={2.5} />
          </div>
        </div>

        {/* RIGHT — Posts to */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2.5 self-center md:self-start">
            <ArrowRight
              className="w-3.5 h-3.5 text-[#FF6D1F]"
              strokeWidth={2.5}
            />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
              {t('postsToLabel')}
            </span>
          </div>
          <PostsToGrid />
        </div>
      </div>
    </section>
  )
}
