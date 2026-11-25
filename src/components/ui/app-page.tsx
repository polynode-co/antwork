import React from 'react'
import { cn } from '@/lib/utils'

/**
 * The workspace page frame.
 *
 * Every app page used to restate its own version of this: dashboard
 * `py-8 md:py-10 gap-6`, posts/media/socials `py-5 md:py-6 gap-5`, compose four
 * breakpoints of its own, calendar no width cap at all. The pages read as
 * subtly unrelated products for no reason anyone had chosen.
 *
 * `bleed` opts out of the centred column for the screens that genuinely want
 * the whole viewport — the calendar grid and the compose canvas. Passing it is
 * a decision, which is the point; today calendar is full-width by omission.
 */
export function PageShell({
  children,
  bleed = false,
  className,
}: {
  children: React.ReactNode
  bleed?: boolean
  className?: string
}) {
  if (bleed) {
    return (
      <div className={cn('flex-1 min-h-0 flex flex-col overflow-hidden bg-paper text-ink', className)}>
        {children}
      </div>
    )
  }

  return (
    <div data-page-scroll="" className="flex-1 min-h-0 overflow-auto bg-paper text-ink">
      <div
        className={cn(
          'mx-auto w-full max-w-[1280px] px-4 sm:px-6 md:px-10 py-6 md:py-8',
          'flex flex-col gap-6',
          className
        )}
      >
        {children}
      </div>
    </div>
  )
}

/** The landing-language look, opted into page by page while the redesign lands. */
export type Look = 'classic' | 'landing'

/**
 * Page title row.
 *
 * `look="landing"` is the workspace pages' row: a flame kicker, a bold title
 * and a soft one-line lede. The kicker was a bracketed 11px mono label and the
 * title light IBM Plex until 2026-10-23, when every workspace page moved to
 * the analytics page's readable type: names in bold sans, nothing in 11px
 * capitals that has to be read rather than glanced at.
 *
 * One heading size. The app currently runs 18px (posts, media, socials), 28px
 * (dashboard), 34px (setup sequence), `text-lg` (calendar, compose) — four
 * scales for the same job. 22px is deliberately far below the marketing hero
 * scale: a dashboard that opens at 68px is a poster, not a tool.
 */
export function PageHeader({
  title,
  eyebrow,
  description,
  meta,
  actions,
  look = 'classic',
  className,
}: {
  title: React.ReactNode
  eyebrow?: string
  description?: React.ReactNode
  meta?: React.ReactNode
  actions?: React.ReactNode
  look?: Look
  className?: string
}) {
  const landing = look === 'landing'
  return (
    <header
      className={cn(
        landing
          ? 'flex items-end justify-between gap-4 flex-wrap pb-6 border-b border-rule'
          : 'flex items-baseline justify-between gap-4 flex-wrap pb-4 border-b border-rule',
        className
      )}
    >
      <div className={cn('flex flex-col min-w-0', landing ? 'gap-2' : 'gap-1.5')}>
        {eyebrow && <Eyebrow look={look}>{eyebrow}</Eyebrow>}
        <h1
          className={
            landing
              ? 'font-sans font-semibold text-[26px] md:text-[30px] leading-[1.1] tracking-[-0.02em] text-ink'
              : 'font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink'
          }
        >
          {title}
        </h1>
        {description && (
          <p
            className={cn(
              'font-sans leading-[1.55] max-w-[720px]',
              landing ? 'text-[14px] text-ink-soft' : 'text-[13px] text-ink-muted'
            )}
          >
            {description}
          </p>
        )}
      </div>
      {/* Wraps under the title on a phone instead of running off the screen. */}
      <div className={cn('flex items-center gap-3', landing ? 'flex-wrap max-w-full' : 'shrink-0')}>
        {meta && <span className="font-sans text-[12px] text-ink-muted">{meta}</span>}
        {actions}
      </div>
    </header>
  )
}

/**
 * Section marker inside a page.
 *
 * The eyebrow does the work the marketing sections give it — it says where you
 * are before the heading says what it is — but at app weight, so a page can
 * carry three of them without shouting.
 */
export function SectionHeading({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4 flex-wrap', className)}>
      <div className="flex flex-col gap-1.5 min-w-0">
        {eyebrow && <Eyebrow rule={false}>{eyebrow}</Eyebrow>}
        <h2 className="font-sans font-semibold text-[14px] text-ink">{title}</h2>
        {description && (
          <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted max-w-[720px]">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  )
}

/**
 * The mono eyebrow, at app scale.
 *
 * This is the marketing site's current section marker — see /automate,
 * /socials and /docs, which `732defd3` and `7570c474` rebuilt onto it:
 * `font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase`
 * followed by a rule that eats the remaining width. 11px here because app
 * sections sit inches apart rather than screens, and the trailing rule is
 * opt-in for the same reason.
 */
export function Eyebrow({
  children,
  rule = false,
  look = 'classic',
  tone = 'flame',
  className,
}: {
  children: React.ReactNode
  rule?: boolean
  /** `landing`: the workspace kicker, "This week · 9 scheduled", in sans. */
  look?: Look
  tone?: 'flame' | 'ink' | 'muted'
  className?: string
}) {
  const color = tone === 'flame' ? 'text-flame' : tone === 'ink' ? 'text-ink' : 'text-[#8C857D]'
  const label =
    look === 'landing' ? (
      <span className={cn('font-sans text-[13px] font-semibold', color, className)}>
        {children}
      </span>
    ) : (
      <span className={cn('font-mono text-[11px] font-bold tracking-[0.28em] uppercase', color, className)}>
        {children}
      </span>
    )

  if (!rule) return label

  return (
    <span className="flex items-baseline gap-4 w-full">
      {label}
      <span className="grow h-px bg-rule-soft" aria-hidden />
    </span>
  )
}

/**
 * A segment inside a CONNECTED control — buttons sharing their borders rather
 * than sitting in a gapped row.
 *
 * Gapped segments read as several small buttons that happen to be adjacent; a
 * shared border reads as one control with a current position, which is what a
 * range or view switch actually is. The active segment is lifted so its ink
 * border wins over the neighbour's hairline instead of being overdrawn by it.
 */
export function segmentInGroup(active: boolean, index: number, className?: string) {
  return segmentClass(active, cn(index > 0 && '-ml-px', active && 'relative z-10', className))
}

/**
 * Segmented control — posts status tabs, media type filter, calendar view
 * switch. All three are hand-rolled today, all three differently.
 */
export function segmentClass(active: boolean, className?: string) {
  return cn(
    'px-3 py-1.5 font-sans text-[12px] font-medium transition-colors border',
    active
      ? 'bg-ink text-paper border-ink'
      : 'bg-paper text-ink-soft border-rule hover:border-ink hover:text-ink',
    className
  )
}
