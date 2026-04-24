'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowDown, Play } from 'lucide-react'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { PostsToGrid } from './posts-to-grid'

export function Hero() {
  const t = useTranslations('aiNative.hero')
  const headlineLines = t('headline').split('\n')
  const subheadLines = t('subhead').split('\n')

  return (
    <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 md:gap-8 min-h-[calc(100svh-73px)] py-10 md:py-12 justify-center">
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
            {i < headlineLines.length - 1 && <br className="hidden sm:block" />}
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
          className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[15px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
        >
          {t('ctaInstall')}
          <ArrowRight className="w-4 h-4" />
        </a>
        <a
          href="#demo"
          className="inline-flex items-center gap-2.5 px-7 py-3.5 border border-[#1A1A1A] text-[#1A1A1A] font-sans text-[15px] font-semibold hover:bg-[#1A1A1A] hover:text-[#FDFCF9] transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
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
            gridClassName="grid-cols-1 sm:grid-cols-2"
          />
        </div>

        {/* CENTER — flow connector */}
        <div className="hidden md:flex flex-col items-center justify-center self-stretch px-2 pt-9">
          <div className="flex items-center justify-center w-9 h-9 rounded-full bg-[#FF6D1F] text-[#FDFCF9] shadow-[0_8px_20px_-8px_rgba(255,109,31,0.5)]">
            <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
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
