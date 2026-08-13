'use client'

// Composable pieces for the feature pages.
//
// These replace `FeaturePageTemplate`, which rendered a fixed stack (hero →
// how-it-works → highlights → use cases → FAQ → related → CTA) for every
// feature. Same order, same rhythm, five times — which is what made the pages
// read as generated. Pages now import the pieces they need and compose their
// own spine, so a scheduling page can lead with a calendar and an install page
// can lead with the installer.
//
// The visual language stays shared on purpose: cream ground, ink borders, the
// raised card treatment from ui/raised-button, one orange accent. Different
// structure, one house style.

import React from 'react'
import { Link } from '@/i18n/routing'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'

export const ORANGE = '#FF6D1F'
export const RULE = '#E5E2DC'

/** Mono eyebrow with a leading rule — the landing's section marker. */
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-6 h-px" style={{ backgroundColor: ORANGE }} />
      <span
        className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase"
        style={{ color: ORANGE }}
      >
        {children}
      </span>
    </div>
  )
}

/** Faint dot ground, masked so it fades before the next section. */
export function DotGrid() {
  return (
    <div
      aria-hidden
      className="absolute inset-0 pointer-events-none opacity-70"
      style={{
        backgroundImage: `radial-gradient(${RULE} 1px, transparent 1px)`,
        backgroundSize: '22px 22px',
        maskImage: 'linear-gradient(to bottom, #000 0%, transparent 85%)',
        WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, transparent 85%)',
      }}
    />
  )
}

export function Section({
  children,
  tinted = false,
  className = '',
}: {
  children: React.ReactNode
  tinted?: boolean
  className?: string
}) {
  return (
    <section
      className={`px-6 md:px-12 lg:px-[72px] py-16 md:py-20 ${
        tinted ? 'bg-[#FAF7F1] border-y border-[#E5E2DC]' : ''
      } ${className}`}
    >
      {children}
    </section>
  )
}

export function SectionHeading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow?: string
  title: string
  subtitle?: string
}) {
  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <h2 className="text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
        {title}
      </h2>
      {subtitle && (
        <p className="font-sans text-[15px] text-[#555555] leading-[1.65]">{subtitle}</p>
      )}
    </div>
  )
}

/**
 * Hero. `lead` is the page's own opening move — a live installer, a calendar,
 * a sample exchange — and is what stops these pages looking alike. Passing
 * nothing gives a text-only hero, which suits the quieter features.
 */
export function FeatureHero({
  icon: Icon,
  eyebrow,
  title,
  subtitle,
  cta,
  onCta,
  lead,
}: {
  icon: LucideIcon
  eyebrow: string
  title: string
  subtitle: string
  cta: string
  onCta: () => void
  lead?: React.ReactNode
}) {
  return (
    <section className="relative px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-16 md:pb-20 overflow-hidden">
      <DotGrid />
      <div className="relative max-w-5xl mx-auto flex flex-col gap-6 items-start">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-9 h-9 shrink-0 bg-[#FFF1E8] border-[1.5px] border-[#1A1A1A]">
            <Icon className="w-4 h-4" style={{ color: ORANGE }} strokeWidth={2} />
          </span>
          <Eyebrow>{eyebrow}</Eyebrow>
        </div>
        <h1 className="text-[40px] sm:text-[52px] md:text-[64px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.05] max-w-3xl">
          {title}
        </h1>
        <p className="font-sans text-[16px] md:text-[17px] text-[#555555] leading-[1.65] max-w-2xl">
          {subtitle}
        </p>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 pt-1">
          <button
            onClick={onCta}
            className={raisedClass(
              'primary',
              'justify-center gap-2.5 px-7 py-3.5 font-sans text-[15px] font-semibold'
            )}
          >
            {cta}
            <ArrowRight className="w-4 h-4" />
          </button>
          <Link
            href="/pricing"
            className={raisedClass(
              'neutral',
              'justify-center gap-2.5 px-7 py-3.5 font-sans text-[15px] font-semibold'
            )}
          >
            See pricing
          </Link>
        </div>
        {lead && <div className="w-full pt-6">{lead}</div>}
      </div>
    </section>
  )
}

export function CardGrid({
  items,
  columns = 'sm:grid-cols-2 lg:grid-cols-3',
}: {
  items: Array<{ icon?: LucideIcon; title: string; description: string }>
  columns?: string
}) {
  return (
    <div className={`grid grid-cols-1 gap-5 md:gap-6 ${columns}`}>
      {items.map((item, i) => (
        <article key={i} className={raisedCardClass('flex flex-col gap-4 p-6 md:p-7')}>
          {item.icon && (
            <span className="inline-flex items-center justify-center w-11 h-11 bg-[#FFF1E8] border-[1.5px] border-[#1A1A1A]">
              <item.icon className="w-5 h-5" style={{ color: ORANGE }} strokeWidth={2} />
            </span>
          )}
          <h3 className="text-[19px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
            {item.title}
          </h3>
          <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">{item.description}</p>
        </article>
      ))}
    </div>
  )
}

/** Ordered steps. Only use where the content really is a sequence. */
export function StepList({
  steps,
}: {
  steps: Array<{ title: string; description: string }>
}) {
  const cols =
    steps.length % 4 === 0
      ? 'sm:grid-cols-2 lg:grid-cols-4'
      : steps.length % 3 === 0
        ? 'sm:grid-cols-2 lg:grid-cols-3'
        : 'sm:grid-cols-2'
  return (
    <ol className={`grid grid-cols-1 gap-5 md:gap-6 ${cols}`}>
      {steps.map((step, i) => (
        <li key={i} className={raisedCardClass('flex flex-col gap-3.5 p-6 md:p-7')}>
          <div className="flex items-center gap-3">
            <span className="w-4 h-px" style={{ backgroundColor: ORANGE }} />
            <span
              className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase"
              style={{ color: ORANGE }}
            >
              Step {String(i + 1).padStart(2, '0')}
            </span>
            <span className="flex items-center gap-1.5" aria-hidden>
              {steps.map((_, j) => (
                <span
                  key={j}
                  className="h-px w-[9px]"
                  style={{ backgroundColor: ORANGE, opacity: j <= i ? 1 : 0.28 }}
                />
              ))}
            </span>
          </div>
          <h3 className="text-[20px] font-semibold text-[#1A1A1A] tracking-[-0.015em] leading-[1.2]">
            {step.title}
          </h3>
          <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">{step.description}</p>
        </li>
      ))}
    </ol>
  )
}

export function Faq({ title, items }: { title: string; items: Array<{ question: string; answer: string }> }) {
  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-8">
      <SectionHeading title={title} />
      <div className="flex flex-col">
        {items.map((item, i) => (
          <details key={i} className="group border-b" style={{ borderColor: RULE }}>
            <summary className="flex items-center justify-between gap-4 cursor-pointer list-none py-5">
              <span className="font-sans text-[16px] font-semibold text-[#1A1A1A]">
                {item.question}
              </span>
              <span
                aria-hidden
                className="shrink-0 font-sans text-[18px] leading-none transition-transform group-open:rotate-45"
                style={{ color: ORANGE }}
              >
                +
              </span>
            </summary>
            <p className="font-sans text-[15px] text-[#555555] leading-[1.65] pb-5 max-w-2xl">
              {item.answer}
            </p>
          </details>
        ))}
      </div>
    </div>
  )
}

export function RelatedFeatures({
  title,
  features,
}: {
  title: string
  features: Array<{ slug: string; title: string; description: string }>
}) {
  return (
    <div className="max-w-5xl mx-auto flex flex-col gap-8">
      <SectionHeading title={title} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 md:gap-6">
        {features.map((f) => (
          <Link
            key={f.slug}
            href={`/features/${f.slug}` as never}
            className={raisedCardClass('group flex flex-col gap-3 p-6 md:p-7')}
          >
            <h3 className="text-[19px] font-semibold text-[#1A1A1A] tracking-[-0.015em] group-hover:text-[#FF6D1F] transition-colors">
              {f.title}
            </h3>
            <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">{f.description}</p>
            <span
              className="mt-auto inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold pt-2"
              style={{ color: ORANGE }}
            >
              Read more
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}

/** Ink closing bar — same device as the landing's contact strip. */
export function FeatureCta({
  title,
  description,
  button,
  onClick,
}: {
  title: string
  description: string
  button: string
  onClick: () => void
}) {
  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 px-6 md:px-10 py-8 md:py-10 bg-[#1A1A1A] text-[#FDFCF9]">
        <div className="flex flex-col gap-2 max-w-xl">
          <h2 className="font-semibold text-[24px] md:text-[30px] leading-[1.15] tracking-[-0.015em]">
            {title}
          </h2>
          <p className="font-sans text-[14.5px] leading-[1.6] text-[#FDFCF9]/75">{description}</p>
        </div>
        <button
          onClick={onClick}
          className={raisedClass(
            'primary',
            'shrink-0 justify-center gap-2.5 px-7 py-3.5 font-sans text-[15px] font-semibold'
          )}
        >
          {button}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}
