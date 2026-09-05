'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'

/**
 * A signed note from the founder, low on the landing page.
 *
 * Placed after the FAQ on purpose. The page's job above this point is the
 * outcome, and a face competing with the hero would slow that down — but by
 * the time someone has read the pricing and the FAQ, the open question has
 * stopped being "what does it do" and become "who is this and will it still
 * be here in six months". This is the answer to that, and only that.
 *
 * Shaped as a note rather than a testimonial card: flame section marker, the
 * sentence at pull-quote size, then a signature. The house language does the
 * rest — ink border, hard offset shadow, square bordered portrait, which is
 * how every other person on this site is framed (the testimonial wall, the
 * blog byline). A soft circle on a hairline was the one place a face was
 * drawn in a different system from everything around it.
 *
 * Capped at 880px inside the 1280px column. Full width left the sentence
 * stretched across a line nobody tracks back from, and stranded the link on
 * its own in a lot of empty paper.
 */
export function FounderNote() {
  const t = useTranslations('aiNative.founderNote')

  return (
    <section className="px-[18px] md:px-10 pb-16 md:pb-24">
      <div className="mx-auto w-full max-w-[880px]">
        {/* Static raised surface, not `raisedCardClass`: nothing here is
            pressable, and the lift-on-hover motion reads as an affordance the
            card does not have. The link inside carries its own. */}
        <div className="flex flex-col sm:flex-row gap-6 sm:gap-7 bg-band border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] p-6 sm:p-8">
          {/* Square and ink-bordered, the frame the testimonial wall and the
              blog byline put a face in. `object-top` because the source is a
              2344x2776 portrait and centring crops the face off the top. */}
          <div className="shrink-0 w-[76px] h-[76px] sm:w-[92px] sm:h-[92px] border-[1.5px] border-ink bg-flame-tint overflow-hidden">
            <Image
              src="/profile-croped.jpg"
              alt=""
              width={184}
              height={184}
              className="w-full h-full object-cover object-top"
            />
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-4">
            {/* The landing's section marker: a short flame rule and a flame
                label. Same one the marketing kit's `Eyebrow` draws. */}
            <div className="flex items-center gap-3">
              <span className="w-6 h-px bg-flame" aria-hidden />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase text-flame">
                {t('eyebrow')}
              </span>
            </div>

            <p className="font-sans text-[16px] md:text-[17.5px] text-ink leading-[1.55]">
              {t('line')}
            </p>

            {/* Signature and link on one row, so the card closes on a line
                rather than trailing off. They stack below `sm`, where a
                right-aligned link would sit under nothing. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 pt-0.5">
              <span className="font-sans text-[14px] font-semibold text-ink">
                {t('name')}
              </span>
              <span className="w-px h-3.5 bg-[#D8D3C9]" aria-hidden />
              <span className="font-sans text-[13.5px] text-ink-muted">{t('role')}</span>
              <Link
                href="/about"
                className="group sm:ml-auto inline-flex items-center gap-[7px] font-sans text-[13.5px] font-semibold text-ink hover:text-flame transition-colors"
              >
                {t('link')}
                <ArrowRight className="w-[14px] h-[14px] group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
