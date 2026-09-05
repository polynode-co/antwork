'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowDown, Play } from 'lucide-react'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { Link } from '@/i18n/routing'
import { PostsToGrid } from './posts-to-grid'
import { raisedClass } from '@/components/ui/raised-button'
import { requestDemo } from './demo-video'

/**
 * Faint square grid behind the whole hero, masked to fade out at the edges
 * so it stays subtle. Sits behind the central column (-z-20).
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

export function Hero() {
  const t = useTranslations('aiNative.hero')
  const subheadLines = t('subhead').split('\n')

  return (
    <section className="relative isolate overflow-x-clip mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 flex flex-col items-center gap-6 md:gap-8 min-h-[calc(100svh-73px)] py-10 md:py-12 justify-center">
      <HeroGrid />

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

      {/* Headline. Plain text on two lines, which is what `headline` already
          held: the swapping-logo version needed a `sr-only` copy of this same
          sentence underneath it so a crawler, a screen reader and the OG card
          got one plain claim. With the claim itself on screen, that duplicate
          goes too.

          `whitespace-pre-line` renders the newline in the message rather than
          splitting it here, so the break is the translator's to place — the
          Spanish line divides in a different spot from the English one. */}
      <h1 className="font-semibold text-[#1A1A1A] text-center text-[34px] sm:text-[52px] md:text-[60px] lg:text-[68px] leading-[1.05] tracking-[-0.025em] max-w-[1100px] whitespace-pre-line">
        {t('headline')}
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
