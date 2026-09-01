import React from 'react'
import Image from 'next/image'
import { Star } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { raisedCardClass } from '@/components/ui/raised-button'
import { getWallTestimonials, type WallTestimonial } from '@/lib/testimonials'

function Initials({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  return (
    <span className="flex items-center justify-center w-11 h-11 shrink-0 bg-[#FFF1E8] border-[1.5px] border-[#1A1A1A] font-sans text-[14px] font-semibold text-[#FF6D1F]">
      {initials}
    </span>
  )
}

function Rating({ value }: { value: number }) {
  return (
    <div className="flex gap-0.5" aria-label={`${value} out of 5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star
          key={i}
          className={
            i < value ? 'w-3.5 h-3.5 text-[#FF6D1F] fill-[#FF6D1F]' : 'w-3.5 h-3.5 text-[#D6D2CA]'
          }
          strokeWidth={2}
        />
      ))}
    </div>
  )
}

function Card({ testimonial }: { testimonial: WallTestimonial }) {
  return (
    <figure className={raisedCardClass('flex flex-col gap-4 p-7 break-inside-avoid mb-5 md:mb-6')}>
      {testimonial.rating !== null && <Rating value={testimonial.rating} />}

      <blockquote className="font-sans text-[15px] text-[#333333] leading-[1.65]">
        {testimonial.text}
      </blockquote>

      <figcaption className="flex items-center gap-3 mt-auto pt-1">
        {testimonial.avatar ? (
          // `unoptimized` on purpose: these are 44px avatars on Senja's CDN, so
          // the optimizer buys nothing, and it keeps the component working
          // whatever host Senja serves from without touching `remotePatterns`.
          <Image
            src={testimonial.avatar}
            alt=""
            width={44}
            height={44}
            unoptimized
            className="w-11 h-11 shrink-0 object-cover border-[1.5px] border-[#1A1A1A]"
          />
        ) : (
          <Initials name={testimonial.name} />
        )}
        <span className="flex flex-col">
          <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
            {testimonial.name}
          </span>
          {testimonial.tagline && (
            <span className="font-sans text-[13px] text-[#777777]">{testimonial.tagline}</span>
          )}
        </span>
      </figcaption>
    </figure>
  )
}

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
            <Card key={testimonial.id} testimonial={testimonial} />
          ))}
        </div>
      </div>
      </div>
    </section>
  )
}
