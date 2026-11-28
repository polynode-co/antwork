import React from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The calm half of the "automate" design language, for the workspace.
 *
 * Marketing can afford to lift every card, because a page holds six of them.
 * A posts table holds sixty rows, and sixty hard shadows read as noise. So the
 * app keeps the palette, the square edges and the ink borders, and drops the
 * shadow on anything that repeats.
 *
 * The rule, in one sentence a reviewer can apply:
 *
 *   Hard shadow (`raisedClass` / `raisedCardClass`) only where the element is
 *   a primary action, or a top-level card in a grid of six or fewer siblings.
 *   Anything repeated per row, per cell, per list item is flat.
 *
 * Lives next to `raised-button.tsx` on purpose — one directory holds the whole
 * vocabulary, so an app kit can't quietly fork from the marketing one.
 */

/**
 * Colour literals, for `style={{}}` and chart props only.
 *
 * Class strings must stay written out in JSX so Tailwind's scanner sees them —
 * `content` in tailwind.config.js does not scan `src/lib/**`, so a class string
 * assembled from a constant elsewhere gets purged. These are for SVG fills,
 * strokes and inline styles, which Tailwind never sees anyway.
 * Marketing does the same thing with ORANGE/RULE in marketing/page-sections.tsx.
 */
export const SURFACE = {
  ink: '#1A1A1A',
  inkSoft: '#555555',
  inkMuted: '#777777',
  inkFaint: '#999999',
  icon: '#A8A29B',
  paper: '#FDFCF9',
  band: '#FAF7F1',
  shell: '#F0ECE3',
  rule: '#E5E2DC',
  ruleSoft: '#EAE7E0',
  flame: '#FF6D1F',
  flameTint: '#FFF1E8',
  lift: '#525252',
  danger: '#B91C1C',
  ok: '#16A34A',
} as const

/**
 * The canonical sequential ramp.
 *
 * Lifted from the dashboard's contribution graph, which already had the only
 * on-palette ramp in the app. Promoted here so the heatmap and any future
 * density chart step through the same five values instead of inventing a sixth
 * scale. Index 0 is "none".
 */
export const FLAME_RAMP = ['#F1ECE2', '#FAD7B6', '#F7B380', '#F58E50', '#FF6D1F'] as const

/**
 * Series colours for categorical charts.
 *
 * Warm ordinal rather than hue-rotated: the app's only chart plots platforms,
 * and a rainbow both fights the single-accent language and implies a meaning
 * the categories don't have. Emphasis carries the signal — accent for the
 * focused series, warm neutrals for context.
 */
export const SERIES_COLORS = [
  '#FF6D1F',
  '#1A1A1A',
  '#B8763A',
  '#777777',
  '#D8933F',
  '#A8A29B',
  '#8C5A28',
  '#C4BFB6',
] as const

/* -------------------------------------------------------------------------- */
/* Surfaces                                                                    */
/* -------------------------------------------------------------------------- */

/** Hairline-ruled surface. Tables, lists, grids — anything repeated. */
export function panelClass(className?: string) {
  return cn('bg-paper border border-rule', className)
}

export function Panel({ className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={panelClass(className)} {...rest} />
}

/** Ink-edged surface with no lift, for a panel that should carry more weight. */
export function firmPanelClass(className?: string) {
  return cn('bg-paper border-[1.5px] border-ink', className)
}

/** Tinted inset: readouts, the strip behind a value, a quiet aside. */
export function readoutClass(className?: string) {
  return cn('bg-band border border-rule px-3 py-2.5 font-sans text-[13px] text-ink', className)
}

/**
 * The agent's surface: the landing's terminal, in the app. Dark, mono, square.
 * Where a page shows what an agent did or will do. At most one per page.
 */
export function agentPanelClass(className?: string) {
  return cn('bg-[#1C1B19] text-[#EDEAE4] rounded-[4px] font-mono', className)
}

/** Inverted panel. At most one per page — a chart, or a closing call to action. */
export function inkPanelClass(className?: string) {
  return cn('bg-ink text-paper border-[1.5px] border-ink', className)
}

/** The band strip that separates a panel's chrome from its data. */
export const panelHeaderClass =
  'flex items-center justify-between gap-3 px-4 py-3 border-b border-rule bg-band'

export function PanelHeader({
  title,
  count,
  actions,
  look = 'classic',
  className,
}: {
  title: React.ReactNode
  count?: React.ReactNode
  actions?: React.ReactNode
  /** `landing`: the redesign's bracketed mono label, `[TOP POSTS · 5]`. */
  look?: 'classic' | 'landing'
  className?: string
}) {
  return (
    <div className={cn(panelHeaderClass, className)}>
      {look === 'landing' ? (
        <h2 className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink truncate">
          [{title}
          {count !== undefined && <span className="tabular-nums"> · {count}</span>}]
        </h2>
      ) : (
        <h2 className="font-sans text-[13px] font-semibold text-ink truncate">
          {title}
          {count !== undefined && (
            <span className="ml-2 font-normal text-[12px] text-ink-muted tabular-nums">{count}</span>
          )}
        </h2>
      )}
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  )
}

/** One row rule for every dense list in the app. */
export function rowClass(className?: string) {
  return cn(
    'flex items-center gap-4 px-4 py-3 text-left transition-colors',
    'border-b border-rule last:border-b-0 hover:bg-band',
    className
  )
}

/* -------------------------------------------------------------------------- */
/* Marks                                                                       */
/* -------------------------------------------------------------------------- */

/** The orange icon tile, straight from the marketing cards. */
export function IconTile({
  icon: Icon,
  size = 'md',
  className,
}: {
  icon: LucideIcon
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center shrink-0 bg-flame-tint border-[1.5px] border-ink',
        size === 'md' ? 'w-11 h-11' : 'w-9 h-9',
        className
      )}
    >
      <Icon
        className={cn('text-flame', size === 'md' ? 'w-5 h-5' : 'w-4 h-4')}
        strokeWidth={2}
        aria-hidden
      />
    </span>
  )
}

export type PostStatus = 'published' | 'scheduled' | 'draft' | 'failed' | 'pending_approval' | 'waiting_in_app' | 'unknown'

/**
 * Tint, dot, label. The dot is the part that does the work: at 10px a column
 * of chips is read by colour before it is read by word, and an outline chip
 * puts that colour on a 1px border where it barely registers.
 *
 * One colour per state, the same everywhere a post's status shows: draft
 * gray, scheduled blue, published green, failed red. Flame is the one colour
 * that asks for someone, so it belongs to "To approve" (Agency approvals).
 */
const statusTone: Record<PostStatus, { bg: string; dot: string; label: string }> = {
  published: { bg: 'bg-[#EEF6F0]', dot: 'bg-ok', label: 'text-ok' },
  scheduled: { bg: 'bg-[#EAF1FD]', dot: 'bg-info', label: 'text-info' },
  pending_approval: { bg: 'bg-flame-tint', dot: 'bg-flame', label: 'text-flame' },
  // A TikTok video in the creator's TikTok app: it asks for them, so flame too.
  waiting_in_app: { bg: 'bg-flame-tint', dot: 'bg-flame', label: 'text-flame' },
  draft: { bg: 'bg-band', dot: 'bg-[#8C857D]', label: 'text-ink-soft' },
  failed: { bg: 'bg-[#FBEDED]', dot: 'bg-danger', label: 'text-danger' },
  unknown: { bg: 'bg-band', dot: 'bg-[#C9C2B7]', label: 'text-ink-muted' },
}

/**
 * Status chip.
 *
 * Replaces the blue/green/red Tailwind-default pills in the posts table and
 * the ad-hoc status ternaries scattered through the dashboard.
 */
export function StatusChip({
  status,
  label,
  className,
}: {
  status: PostStatus
  label: string
  className?: string
}) {
  const tone = statusTone[status]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-[5px] rounded-[3px]',
        tone.bg,
        className
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', tone.dot)} aria-hidden />
      <span
        className={cn(
          'font-mono text-[10px] font-semibold tracking-[0.06em] whitespace-nowrap',
          tone.label
        )}
      >
        {label}
      </span>
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* States                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * One empty state.
 *
 * It replaced four: ui/empty-state.tsx (media's only, and still on the old
 * grey palette), a hand-rolled block in socials-tab, inline one-liners on the
 * dashboard, and the posts page folding its message into the `<h1>` and
 * rendering nothing. The action is the only thing here allowed a shadow.
 */
export function AppEmptyState({
  icon,
  art,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon
  /** Takes the icon tile's place, for the empty states that get the mascot. */
  art?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-14 text-center',
        className
      )}
    >
      {art ?? <IconTile icon={icon} />}
      <h3 className="font-sans text-[15px] font-semibold text-ink">{title}</h3>
      {description && (
        <p className="font-sans text-[13px] leading-[1.55] text-ink-muted max-w-sm">
          {description}
        </p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

/**
 * The same empty state, for a column instead of a page.
 *
 * `AppEmptyState` is sized for the body of a panel or a route — 44px mark,
 * 56px of vertical air, a description that runs to `max-w-sm`. Dropped into
 * the compose sidebar it eats the fold, so that surface grew its own version
 * instead: a dashed grey box with one line of `text-sm` prose and an
 * underlined orange text link. No mark, no heading, and the only action on the
 * screen that isn't a button.
 *
 * This is the compact sibling, in the same vocabulary: the flame mark at `sm`,
 * a real heading, and an `action` slot that takes a `RaisedButton` like every
 * other call to action in the workspace.
 *
 * The border stays DASHED, which is the one thing the old block had right.
 * Solid says "a thing is here"; dashed says "a thing goes here and doesn't
 * exist yet", which is what an empty state means — the media carousel's add
 * tile, the heatmap's empty cell and the logo drop target all already use it
 * that way.
 */
export function AppInlineEmpty({
  icon,
  art,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon
  /** Replaces the icon tile, as on AppEmptyState (Anty, usually). */
  art?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-2.5 px-4 py-5 text-center',
        'bg-band border border-dashed border-[#D8D3C9] rounded-[4px]',
        className
      )}
    >
      {art ?? <IconTile icon={icon} size="sm" />}
      <h3 className="font-sans text-[13px] font-semibold text-ink">{title}</h3>
      {description && (
        <p className="font-sans text-[12px] leading-[1.5] text-ink-muted max-w-[34ch]">
          {description}
        </p>
      )}
      {action && <div className="mt-0.5">{action}</div>}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Form chrome                                                                 */
/* -------------------------------------------------------------------------- */

export const inputClass =
  'w-full bg-paper border border-rule px-3 py-2 font-sans text-[13px] text-ink ' +
  'placeholder:text-[#A8A29B] focus:outline-none focus:border-ink focus:ring-2 focus:ring-flame/20'

export const labelClass =
  'font-sans text-[11px] font-bold tracking-[0.16em] uppercase text-ink-muted'

/**
 * Modal surface. Reuses the accent-strip device already in user-menu.tsx,
 * which is the one piece of app chrome that was already correct.
 */
export const dialogSurfaceClass =
  'bg-paper border-[1.5px] border-ink rounded-none p-0 gap-0 ' +
  'shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden'

export const dialogAccentStrip = 'h-[2px] w-full bg-flame'
