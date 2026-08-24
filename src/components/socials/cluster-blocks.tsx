'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'
import { raisedClass } from '@/components/ui/raised-button'

/**
 * The three primitives the /socials and /automate clusters share.
 *
 * They lived inside `social-page-template` until the hub needed the same
 * look; a second copy would have been the third place the orange tick and
 * the stat panel were defined by hand.
 */

/** The cluster's one motif: an orange tick over the heading. */
export function SectionHead({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-3.5">
      <span className="w-7 h-0.5 bg-[#FF6D1F]" aria-hidden="true" />
      <h2 className="text-[28px] md:text-[38px] font-bold tracking-[-0.025em] leading-[1.1]">
        {title}
      </h2>
    </div>
  )
}

export function Stat({
  label,
  value,
  className,
}: {
  label: string
  value: string
  className?: string
}) {
  return (
    <div className={`px-6 py-5 flex flex-col gap-1.5 ${className ?? ''}`}>
      <span className="font-mono text-[10px] font-bold tracking-[0.2em] text-[#A8A29B] uppercase">
        {label}
      </span>
      <span className="text-[26px] md:text-[34px] font-bold tracking-[-0.03em] leading-none">
        {value}
      </span>
    </div>
  )
}

export function OnwardLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href as never}
      className={raisedClass('neutral', 'gap-2.5 px-5 py-3.5 font-sans text-[14.5px] font-medium')}
    >
      {label}
      <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
    </Link>
  )
}
