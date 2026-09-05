'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowDown, Play } from 'lucide-react'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { Link } from '@/i18n/routing'
import { PostsToGrid, POST_PLATFORMS } from './posts-to-grid'
import { ConnectorFan } from './connector-fan'
import { MCP_CLIENTS } from '@/lib/mcp-install'
import { raisedClass } from '@/components/ui/raised-button'
import { BrandTile } from '@/components/ui/brand-tile'
import { requestDemo } from './demo-video'

/**
 * The faces shown inline in the headline.
 *
 * Four of each, off the front of the lists that drive the grids below, so a
 * platform or client added there needs no second edit here. Four rather than
 * all eight because the cluster is a word inside a sentence: at eight it stops
 * being punctuation and becomes a second grid, and the line no longer scans.
 */
const HEADLINE_FACES = 4
const SOCIAL_FACES = POST_PLATFORMS.slice(0, HEADLINE_FACES)
const AGENT_FACES = MCP_CLIENTS.slice(0, HEADLINE_FACES)

/**
 * Overlapping tiles, read as one glyph in the line.
 *
 * Absolutely positioned rather than a negative-margin flex row: the ring on
 * each tile has to be painted OVER its left neighbour, and stacking order in a
 * flex row follows the DOM, so the last tile would ring the wrong way round.
 */
function FaceCluster({
  faces,
}: {
  faces: { name: string; logo: string; invert?: boolean }[]
}) {
  const step = 46
  return (
    <span
      aria-hidden="true"
      className="relative inline-block shrink-0 h-[52px] md:h-[68px] align-middle"
      style={{ width: (faces.length - 1) * step + 68 }}
    >
      {faces.map((f, i) => (
        <span key={f.name} className="absolute top-0" style={{ left: i * step, zIndex: i }}>
          <BrandTile logo={f.logo} name="" invert={f.invert} size="headline" ring />
        </span>
      ))}
    </span>
  )
}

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
  const headlineLines = t('headline').split('\n')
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

      {/* Headline — "Manage [socials] every social / from [agents] any AI".

          The clusters replace a slider that rotated one face at a time. The
          slider had to reserve a fixed box for its widest face and keep the
          line centred around it, which is a lot of machinery to say "and
          others"; four overlapping tiles say it at a glance and hold still.

          The static sentence stays in the document as the accessible name, and
          is what the OG card renders, so a crawler, a screen reader and the
          share image all get one plain claim while the tiles are decoration
          layered on top.

          Each line is its own flex row so the two clusters cannot share a line
          and shove each other. The section clips horizontally as the backstop:
          a cluster overflowing a narrow phone is paint, not layout, and
          flex-wrap cannot see it. */}
      <h1 className="font-semibold text-[#1A1A1A] text-center text-[34px] sm:text-[56px] md:text-[68px] lg:text-[86px] leading-[1.06] tracking-[-0.03em] max-w-[1200px]">
        <span className="sr-only">{headlineLines.join(' ')}</span>
        <span aria-hidden="true" className="flex flex-col items-center gap-y-1">
          <span className="flex flex-wrap items-center justify-center gap-x-[0.22em]">
            <span>{t('headlineVerb')}</span>
            <FaceCluster faces={SOCIAL_FACES} />
            <span>{t('headlineSocials')}</span>
          </span>
          <span className="flex flex-wrap items-center justify-center gap-x-[0.22em]">
            <span>{t('headlineFrom')}</span>
            <FaceCluster faces={AGENT_FACES} />
            <span>{t('headlineAny')}</span>
          </span>
        </span>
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

      {/* The constellation: AI clients (interactive) → Antwork → social
          platforms (decorative). Stacks on mobile, where the fan is dropped
          and the two header arrows carry the direction instead. */}
      <div
        id="install"
        className="w-full mt-2 scroll-mt-24 flex flex-col md:flex-row md:items-start md:justify-center gap-6 md:gap-0"
      >
        {/* LEFT — install grid */}
        <div className="flex flex-col gap-[18px] md:flex-1 md:min-w-0">
          <div className="flex items-center gap-2.5 self-center md:self-start">
            <span className="font-sans text-[11px] md:text-[13px] font-bold tracking-[0.2em] text-[#1A1A1A]">
              {t('pickLabel')}
            </span>
            <ArrowDown
              className="w-3.5 h-3.5 md:w-4 md:h-4 text-[#FF6D1F] animate-bounce"
              strokeWidth={2.5}
            />
          </div>
          <InstallPanel mode="public" hideHeader gridClassName="grid-cols-2 gap-4" />
        </div>

        {/* CENTRE — the wiring. `pt-[52px]` drops the fan's first port onto the
            first card's centre, past the header row above the grids. */}
        <div className="hidden md:block pt-[52px]">
          <ConnectorFan label={t('hubLabel')} />
        </div>

        {/* RIGHT — where it lands */}
        <div className="flex flex-col gap-[18px] md:flex-1 md:min-w-0">
          <div className="flex items-center gap-2.5 self-center md:self-end">
            <ArrowRight
              className="w-3.5 h-3.5 md:w-4 md:h-4 text-[#FF6D1F]"
              strokeWidth={2.5}
            />
            <span className="font-sans text-[11px] md:text-[13px] font-bold tracking-[0.2em] text-[#1A1A1A]">
              {t('postsToLabel')}
            </span>
          </div>
          <PostsToGrid />
        </div>
      </div>
    </section>
  )
}
