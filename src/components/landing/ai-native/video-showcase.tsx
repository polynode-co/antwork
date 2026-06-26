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
        {/* Title */}
        <div className="flex flex-col items-center gap-5">
          <h2 className="font-semibold text-[#1A1A1A] text-center text-[32px] md:text-[40px] lg:text-[48px] leading-[1.1] tracking-[-0.015em] lg:whitespace-nowrap">
            {t('title')}
          </h2>
        </div>

        {/* Video frame — clean, app-focused: thin border, black matte, no chrome mockup */}
        <div className="w-full border border-[#E5E2DC] bg-black">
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
