'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowDown } from 'lucide-react'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { PostsToGrid } from './posts-to-grid'
import { raisedClass } from '@/components/ui/raised-button'

const BACKGROUND_ANTS: Array<{
  top: string
  left?: string
  right?: string
  size: number
  rotate: number
  opacity: number
  hideOnMobile?: boolean
}> = [
  { top: '6%', left: '6%', size: 46, rotate: -22, opacity: 0.07 },
  { top: '11%', right: '7%', size: 58, rotate: 36, opacity: 0.06 },
  { top: '26%', left: '14%', size: 30, rotate: 70, opacity: 0.06, hideOnMobile: true },
  { top: '34%', right: '14%', size: 36, rotate: -55, opacity: 0.06, hideOnMobile: true },
  { top: '44%', left: '3%', size: 40, rotate: 110, opacity: 0.07 },
  { top: '50%', right: '4%', size: 50, rotate: -8, opacity: 0.06 },
  { top: '66%', left: '10%', size: 34, rotate: 20, opacity: 0.06, hideOnMobile: true },
  { top: '72%', right: '11%', size: 42, rotate: -80, opacity: 0.06, hideOnMobile: true },
  { top: '86%', left: '22%', size: 28, rotate: 140, opacity: 0.06 },
  { top: '84%', right: '24%', size: 32, rotate: -130, opacity: 0.06 },
  // Center cluster — softer so they don't fight with the headline / CTAs
  { top: '4%', left: '46%', size: 26, rotate: 95, opacity: 0.05, hideOnMobile: true },
  { top: '18%', left: '34%', size: 22, rotate: -40, opacity: 0.045, hideOnMobile: true },
  { top: '22%', left: '58%', size: 30, rotate: 160, opacity: 0.045, hideOnMobile: true },
  { top: '40%', left: '38%', size: 24, rotate: 25, opacity: 0.04, hideOnMobile: true },
  { top: '46%', left: '62%', size: 28, rotate: -110, opacity: 0.045, hideOnMobile: true },
  { top: '58%', left: '30%', size: 26, rotate: 80, opacity: 0.05, hideOnMobile: true },
  { top: '60%', left: '54%', size: 32, rotate: -15, opacity: 0.05, hideOnMobile: true },
  { top: '78%', left: '44%', size: 24, rotate: 50, opacity: 0.05, hideOnMobile: true },
]

function HeroBackgroundAnts() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {BACKGROUND_ANTS.map((ant, i) => (
        <Image
          key={i}
          src="/logo.svg"
          alt=""
          width={ant.size}
          height={ant.size}
          unoptimized
          aria-hidden="true"
          className={ant.hideOnMobile ? 'hidden md:block absolute select-none' : 'absolute select-none'}
          style={{
            top: ant.top,
            left: ant.left,
            right: ant.right,
            opacity: ant.opacity,
            transform: `rotate(${ant.rotate}deg)`,
          }}
        />
      ))}
    </div>
  )
}

export function Hero() {
  const t = useTranslations('aiNative.hero')
  const headlineLines = t('headline').split('\n')
  const subheadLines = t('subhead').split('\n')

  return (
    <section className="relative isolate px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 md:gap-8 min-h-[calc(100svh-73px)] py-10 md:py-12 justify-center">
      <HeroBackgroundAnts />
      {/* Eyebrow */}
      <div className="flex items-center gap-2.5">
        <span className="w-7 h-px bg-[#FF6D1F]" />
        <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
          {t('eyebrow')}
        </span>
        <span className="w-7 h-px bg-[#FF6D1F]" />
      </div>

      {/* Headline */}
      <h1 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[36px] sm:text-[52px] md:text-[60px] lg:text-[68px] leading-[1.02] tracking-[-0.025em] max-w-[1100px]">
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
        <a
          href="#install"
          className={raisedClass(
            'primary',
            'gap-2.5 px-7 py-3.5 font-sans text-[15px] font-semibold'
          )}
        >
          {t('ctaInstall')}
          <ArrowDown className="w-4 h-4" />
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
