import React from 'react'
import { getTranslations } from 'next-intl/server'
import { TestimonialCard } from '@/components/testimonial/testimonial-card'
import { getWallTestimonials } from '@/lib/testimonials'

/**
 * Testimonials come from Senja (collection, approval and imports live there);
 * the markup is ours so the wall matches the rest of the landing page. Renders
 * nothing at all when there are no testimonials yet — an empty or one-card wall
 * is worse social proof than no wall.
 */
export async function WallOfLove() {
  const [t, testimonials] = await Promise.all([
    getTranslations('aiNative.testimonials'),
    getWallTestimonials(),
  ])

  if (testimonials.length === 0) return null

  return (
    <section
      id="testimonials"
      className="scroll-mt-24 px-[18px] md:px-10 py-20 md:py-28 bg-[#FAF7F1]"
    >
      <div className="mx-auto w-full max-w-[1280px]">
      <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-12 md:gap-16">
        <div className="flex flex-col items-center gap-5">
          <span className="font-sans text-[13px] font-semibold tracking-[0.12em] text-[#FF6D1F]">
            {t('eyebrow')}
          </span>
          <h2 className="font-semibold text-[#1A1A1A] text-center text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em] max-w-[820px] whitespace-pre-line">
            {t('headline')}
          </h2>
        </div>

        {/* CSS columns rather than a grid: testimonials are wildly uneven in
            length, and columns let short ones tuck under long ones instead of
            leaving a row of half-empty cards. */}
        <div className="w-full columns-1 md:columns-2 lg:columns-3 gap-5 md:gap-6">
          {testimonials.map((testimonial) => (
            <TestimonialCard
              key={testimonial.id}
              testimonial={testimonial}
              className="break-inside-avoid mb-5 md:mb-6"
            />
          ))}
        </div>
      </div>
      </div>
    </section>
  )
}
