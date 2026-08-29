'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'

type Shot = {
  src: string
  width: number
  height: number
  captionKey: string
}

const SHOTS: Shot[] = [
  { src: '/product/01-list-posts.png', width: 1064, height: 1286, captionKey: 'listPosts' },
  { src: '/product/03-get-calendar.png', width: 1058, height: 932, captionKey: 'getCalendar' },
  { src: '/product/04-engagement-history.png', width: 1054, height: 908, captionKey: 'engagement' },
  { src: '/product/02-get-post.png', width: 1062, height: 676, captionKey: 'getPost' },
  { src: '/product/05-list-social-accounts.png', width: 1086, height: 898, captionKey: 'accounts' },
]

/**
 * The real iframe captures. Lives on the interactive-panels feature page; the
 * landing links there instead of carrying the whole gallery.
 *
 * `hideHeading` suppresses the title/subhead for callers that already have an
 * H1 saying the same thing.
 */
export function McpAppsShowcase({ hideHeading = false }: { hideHeading?: boolean } = {}) {
  const t = useTranslations('aiNative.mcpApps')

  return (
    <section className="px-[18px] md:px-10 py-20 md:py-28 bg-[#FAF7F1]">
      <div className="mx-auto w-full max-w-[1280px]">
      <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-10 md:gap-14">
        {/* Title + subhead */}
        {!hideHeading && (
        <div className="flex flex-col items-center gap-5">
          <h2 className="font-semibold text-[#1A1A1A] text-center text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em] max-w-[820px]">
            {t('title')}
          </h2>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[16px] leading-[1.55] max-w-[620px]">
            {t('subhead')}
          </p>
        </div>
        )}

        {/* Masonry of real iframe captures (already chrome-labeled per tool) */}
        <div className="w-full columns-1 md:columns-2 gap-6 md:gap-7">
          {SHOTS.map((shot) => (
            <figure key={shot.src} className="break-inside-avoid mb-6 md:mb-7">
              <div className="overflow-hidden border border-[#E5E2DC] bg-white shadow-[0_12px_40px_-16px_rgba(26,26,26,0.18)]">
                <Image
                  src={shot.src}
                  alt={t(`items.${shot.captionKey}`)}
                  width={shot.width}
                  height={shot.height}
                  sizes="(max-width: 768px) 100vw, 540px"
                  className="block w-full h-auto"
                />
              </div>
              <figcaption className="mt-3 font-sans text-[13px] text-[#555555] leading-[1.5]">
                {t(`items.${shot.captionKey}`)}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
      </div>
    </section>
  )
}
