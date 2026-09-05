'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'

/**
 * A two-line founder note, low on the landing page.
 *
 * Placed after the FAQ on purpose. The page's job above this point is the
 * outcome, and a face competing with the hero would slow that down — but by
 * the time someone has read the pricing and the FAQ, the open question has
 * stopped being "what does it do" and become "who is this and will it still
 * be here in six months". This is the answer to that, and only that.
 *
 * A strip, not a section: no heading, no story, no second CTA fighting with
 * the one above it. The full version is /about, one click away.
 */
export function FounderNote() {
  const t = useTranslations('aiNative.founderNote')

  return (
    <section className="px-[18px] md:px-10 pb-16 md:pb-20">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-6 bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px] px-6 py-6 md:px-8">
          {/* `object-top`: the source is a tall portrait and centring it crops
              the face off the top. Same framing the footer chip uses. */}
          <Image
            src="/profile-croped.jpg"
            alt=""
            width={128}
            height={128}
            className="w-16 h-16 shrink-0 rounded-full border border-rule object-cover object-top"
          />
          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <p className="font-sans text-[15px] text-ink leading-[24px]">{t('line')}</p>
            <p className="font-sans text-[13.5px] text-ink-muted leading-[21px]">{t('signature')}</p>
          </div>
          <Link
            href="/about"
            className="group shrink-0 inline-flex items-center gap-[7px] font-sans text-[14px] font-semibold text-ink hover:text-flame transition-colors"
          >
            {t('link')}
            <ArrowRight className="w-[15px] h-[15px] group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>
      </div>
    </section>
  )
}
