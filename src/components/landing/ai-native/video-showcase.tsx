'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { getConfig } from '@/lib/config'

// Served from the public-read `/landing/` path in Firebase Storage (see storage.rules).
// The 23MB file is gitignored (*.mp4) so it can't ship in the Next bundle.
const videoSrc = `https://firebasestorage.googleapis.com/v0/b/${getConfig().firebase.storageBucket}/o/landing%2Flanding-demo.mp4?alt=media`

export function VideoShowcase() {
  const t = useTranslations('aiNative.videoShowcase')

  return (
    <section
      id="demo"
      className="scroll-mt-24 px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FDFCF9]"
    >
      <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-8 md:gap-10">
        {/* Eyebrow + title */}
        <div className="flex flex-col items-center gap-5">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#1A1A1A]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
              {t('eyebrow')}
            </span>
            <span className="w-7 h-px bg-[#1A1A1A]" />
          </div>
          <h2 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em] max-w-[820px]">
            {t('title')}
          </h2>
        </div>

        {/* Video frame */}
        <div className="w-full bg-white border border-[#E5E2DC] shadow-[0_12px_40px_-16px_rgba(26,26,26,0.18)]">
          {/* Chrome */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E2DC] bg-[#FAF7F1]">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E5E2DC]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#E5E2DC]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#E5E2DC]" />
            </div>
            <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#FF6D1F]">
              ANTWORK ✓
            </span>
          </div>

          <video
            className="block w-full h-auto"
            src={videoSrc}
            autoPlay
            muted
            loop
            playsInline
            controls
            preload="metadata"
          />
        </div>
      </div>
    </section>
  )
}
