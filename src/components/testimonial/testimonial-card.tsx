import React from 'react'
import Image from 'next/image'
import { Star } from 'lucide-react'
import { raisedCardClass } from '@/components/ui/raised-button'
import type { WallTestimonial } from '@/lib/testimonials'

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

/**
 * One card on the landing page's wall of love.
 *
 * Shared with the testimonial form, whose preview renders this exact component,
 * so what someone sees before submitting is what the wall would show.
 */
export function TestimonialCard({
  testimonial,
  className,
}: {
  testimonial: Omit<WallTestimonial, 'id'>
  className?: string
}) {
  return (
    <figure className={raisedCardClass(`flex flex-col gap-4 p-7 ${className ?? ''}`)}>
      {testimonial.rating !== null && <Rating value={testimonial.rating} />}

      <blockquote className="font-sans text-[15px] text-[#333333] leading-[1.65] break-words">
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
