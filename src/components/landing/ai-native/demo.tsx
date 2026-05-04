'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Play } from 'lucide-react'

/**
 * Hero-anchored demo video section.
 *
 * Swap the placeholder for a real video by either:
 *   1. Replacing the inner <div> with an <iframe> (YouTube / Vimeo / Loom embed)
 *   2. Or a native <video src="..." poster="..." controls /> element.
 * Keep the 16:9 aspect ratio wrapper either way.
 */
export function Demo() {
  const t = useTranslations('aiNative.demo')
  return (
    <section
      id="demo"
      className="bg-[#FDFCF9] px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24 pb-20 md:pb-28 scroll-mt-24"
    >
      <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-10 md:gap-12">
        {/* Eyebrow */}
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-px bg-[#FF6D1F]" />
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
            {t('eyebrow')}
          </span>
          <span className="w-7 h-px bg-[#FF6D1F]" />
        </div>

        {/* Headline */}
        <h2 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[36px] md:text-[52px] lg:text-[64px] leading-[1.05] tracking-[-0.02em] max-w-[900px]">
          {t('headlinePrefix')} <span className="italic">{t('headlineWord1')}</span> {t('headlineConnector')}{' '}
          <span className="italic">{t('headlineWord2')}</span>
        </h2>

        {/* Video player — 16:9 placeholder. Swap for an iframe or <video>. */}
        <div className="w-full">
          <div className="relative w-full aspect-video bg-[#17151B] border border-[#E5E2DC] overflow-hidden group cursor-pointer">
            {/* Subtle gradient backdrop while no video is wired in */}
            <div
              className="absolute inset-0 opacity-50"
              style={{
                background:
                  'radial-gradient(circle at 50% 40%, rgba(255,109,31,0.18) 0%, transparent 60%)',
              }}
            />

            {/* Center play button */}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex items-center justify-center w-20 h-20 md:w-24 md:h-24 rounded-full bg-[#FF6D1F] group-hover:scale-105 transition-transform shadow-[0_20px_60px_-10px_rgba(255,109,31,0.5)]">
                <Play className="w-8 h-8 md:w-10 md:h-10 text-[#1A1A1A] ml-1" fill="#1A1A1A" />
              </div>
            </div>

            {/* Bottom-left caption — placeholder timestamp */}
            <div className="absolute bottom-5 left-5 flex items-center gap-2 px-3 py-1.5 bg-[#1A1A1A]/80 backdrop-blur-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF6D1F]" />
              <span className="font-mono text-[11px] tracking-wider text-[#FDFCF9]">
                00:00 / 01:30
              </span>
            </div>
          </div>

          {/* Caption */}
          <p className="font-playfair italic text-[15px] md:text-[16px] text-center text-[#777777] mt-5 whitespace-pre-line">
            {t('caption')}
          </p>
        </div>
      </div>
    </section>
  )
}
