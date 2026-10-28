import React from 'react'
import { CopyButton } from '@/components/docs/copy-button'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { ArrowRight, Check } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { PhoneStickyBar } from '@/components/automate/phone-sticky-bar'
import { Band, SITE_BAND, SITE_COLUMN } from '@/components/ui/site-container'
import { cn } from '@/lib/utils'

/**
 * Shared chrome for the `/automate` cluster.
 *
 * The cluster is one index, eight client hubs and sixty-four leaves, and every
 * one of them is somebody's first page on this site. Before this module each
 * of the three route files carried its own copy of the hero, the section head,
 * the onward links and the closing panel, which is how the hub ended up with a
 * 74px headline and the leaves with 78px.
 *
 * The vocabulary is the marketing half of the "automate" surface language, the
 * same one `/contact` and `/docs/*` were rebuilt on: paper and band, ink
 * hairlines, mono eyebrows, IBM Plex for display, and the flame accent spent
 * once per element.
 *
 * One rule worth stating because this cluster is where it bites. `app-surface`
 * reserves the hard offset shadow for a primary action or a top-level card in
 * a grid of six or fewer. Both grids here hold eight, so the cards are flat
 * ink-ruled panels and the lift is spent on the buttons. Eight lifted cards
 * read as texture, not as eight things you can press.
 */

/**
 * One horizontal rhythm for every band on these pages, and it is the site's,
 * not this cluster's. See `site-container.tsx`.
 */
export const GUTTER = cn(SITE_BAND, SITE_COLUMN)

/* -------------------------------------------------------------------------- */
/* Bands                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The strip under the header: where you are, and one fact worth carrying above
 * the fold. The last crumb is the current page and is not a link.
 */
export function ContextBar({
  crumbs,
  note,
}: {
  crumbs: { label: string; href?: string }[]
  note?: string
}) {
  return (
    <Band
      as="div"
      outerClassName="bg-band border-b border-[#D8D3C9]"
      className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-3"
    >
      <>
        <nav aria-label={crumbs[0]?.label} className="flex items-center gap-[9px] min-w-0">
          {crumbs.map((crumb, i) => (
            <React.Fragment key={`${crumb.label}-${i}`}>
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className="font-mono text-[10px] tracking-[0.12em] text-[#8C857D]"
                >
                  /
                </span>
              )}
              {crumb.href && i < crumbs.length - 1 ? (
                <Link
                  href={crumb.href as never}
                  className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#8C857D] hover:text-ink transition-colors truncate"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span
                  className={cn(
                    'font-mono text-[10px] tracking-[0.12em] uppercase truncate',
                    i === crumbs.length - 1 ? 'font-semibold text-ink' : 'text-[#8C857D]'
                  )}
                >
                  {crumb.label}
                </span>
              )}
            </React.Fragment>
          ))}
        </nav>
        {note && (
          <span className="font-mono text-[10px] leading-[15px] tracking-[0.09em] uppercase text-ink-muted md:whitespace-nowrap">
            {note}
          </span>
        )}
      </>
    </Band>
  )
}

/** A `LABEL value` pill. `accent` marks the one fact that differentiates. */
export interface Chip {
  label: string
  value: string
  accent?: boolean
}

export function ChipRow({ chips }: { chips: Chip[] }) {
  return (
    <div className="flex flex-wrap items-center gap-[9px]">
      {chips.map((chip) => (
        <span
          key={`${chip.label}-${chip.value}`}
          className="inline-flex items-center gap-2 px-[11px] py-[7px] bg-paper border border-[#D8D3C9] rounded-[3px]"
        >
          {chip.accent && (
            <span aria-hidden="true" className="w-1.5 h-1.5 shrink-0 rounded-full bg-flame" />
          )}
          <span className="font-mono text-[9px] tracking-[0.11em] uppercase text-[#8C857D]">
            {chip.label}
          </span>
          <span className="font-mono text-[11px] font-semibold text-ink whitespace-nowrap">
            {chip.value}
          </span>
        </span>
      ))}
    </div>
  )
}

/**
 * The hero.
 *
 * One size across the whole cluster on purpose. These are sixty-four separate
 * landing pages; each is an arrival, so ranking a leaf below its hub with type
 * size would only mean the visitor who landed on the leaf got the smaller
 * welcome.
 */
export function AutomateHero({
  eyebrow,
  title,
  lede,
  chips,
  answers,
  fine,
  mark,
  cta,
  install,
  aside,
}: {
  eyebrow: string
  title: React.ReactNode
  lede: string
  chips?: Chip[]
  /**
   * Short yes/no answers to the questions a searcher arrives with ("does it
   * work", "how long", "what does it cost"), shown as check-marked pills under
   * the lede. The leaf pages use these; the mono `chips` stay for the hubs.
   */
  answers?: string[]
  /** Small print under the actions: the price and the absence of keys. */
  fine?: string
  /** Identity marker above the eyebrow — the client logo, or client × platform. */
  mark?: React.ReactNode
  /**
   * The primary action, under the chips.
   *
   * `/docs/mcp` puts one here and these pages had none: every route in the
   * cluster argued for connecting an assistant and then made the reader scroll
   * past four sections to a closing panel to do it. `secondary` is the quiet
   * in-page jump beside it.
   */
  cta?: {
    href: string
    label: string
    secondary?: { href: string; label: string }
    /** Replaces the primary link, for an action that needs the browser (Connect Claude). */
    action?: React.ReactNode
    /** No primary button: the `install` card above already holds the action. */
    hidePrimary?: boolean
    /** Below `md` the page carries the action elsewhere (the Claude leaf's sticky bar). */
    hideOnPhone?: boolean
    /**
     * Below `md` the primary moves into a sticky bar at the bottom of the
     * viewport (`phoneBarFor` decides which pages); the secondary stays. The
     * bar renders `stickyAction`, a full-width twin of `action`, or this
     * `href` and `label` as a full-width link. The page adds
     * `PhoneStickyBarSpacer` after its footer.
     */
    stickyOnPhone?: boolean
    stickyAction?: React.ReactNode
  }
  /**
   * The install itself (a command, a value or a one-click button), in the
   * left column above the actions, where the reader decides to act.
   */
  install?: React.ReactNode
  /** Optional right-hand column: the proof. */
  aside?: React.ReactNode
}) {
  return (
    <Band
      outerClassName="border-b border-rule"
      className="flex flex-col lg:flex-row lg:items-start gap-10 lg:gap-14 pt-10 md:pt-[54px] pb-9 md:pb-12"
    >
      <>
        <div className="flex-1 min-w-0 flex flex-col gap-6">
          {mark}
          <div className="flex flex-col gap-3.5">
            <span className="font-mono text-[11px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
              {eyebrow}
            </span>
            <h1 className="font-ibm-plex text-[34px] md:text-[46px] font-bold leading-[1.05] tracking-[-0.01em] text-ink max-w-[19ch]">
              {title}
            </h1>
            <p className="font-sans text-[16px] md:text-[17px] leading-[27px] text-ink-soft max-w-[62ch]">
              {lede}
            </p>
          </div>
          {chips && chips.length > 0 && <ChipRow chips={chips} />}
          {answers && answers.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {answers.map((a) => (
                <li
                  key={a}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-band border border-rule rounded-full font-sans text-[13px] font-medium text-ink"
                >
                  <Check aria-hidden="true" className="w-3.5 h-3.5 text-ok" strokeWidth={2.5} />
                  {a}
                </li>
              ))}
            </ul>
          )}
          {install && <div className="w-full max-w-[560px]">{install}</div>}
          {cta && (
            <div className={cn('flex-wrap items-center gap-3', cta.hideOnPhone ? 'hidden md:flex' : 'flex')}>
              {cta.hidePrimary ? null : (
                // `md:contents` leaves the desktop row exactly as it was.
                <span className={cta.stickyOnPhone ? 'hidden md:contents' : 'contents'}>
                  {cta.action ?? (
                    <CtaLink href={cta.href} className={raisedButtonClass('primary', 'md')}>
                      {cta.label}
                      <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
                    </CtaLink>
                  )}
                </span>
              )}
              {cta.secondary && (
                <a href={cta.secondary.href} className={raisedButtonClass('neutral', 'md')}>
                  {cta.secondary.label}
                  <ArrowRight aria-hidden="true" className="w-[15px] h-[15px] text-flame" strokeWidth={2.5} />
                </a>
              )}
            </div>
          )}
          {fine && <p className="-mt-2 font-sans text-[12.5px] text-ink-muted">{fine}</p>}
        </div>
        {aside && <div className="w-full lg:w-[420px] shrink-0">{aside}</div>}
        {cta?.stickyOnPhone && !cta.hidePrimary ? (
          <PhoneStickyBar>
            {cta.stickyAction ?? (
              <CtaLink href={cta.href} className={raisedButtonClass('primary', 'md', 'w-full justify-center')}>
                {cta.label}
                <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
              </CtaLink>
            )}
          </PhoneStickyBar>
        ) : null}
      </>
    </Band>
  )
}

/**
 * Section head: the title over an ink rule, with an optional mono note.
 *
 * No ordinal. `/docs/mcp` numbers its sections because it is a reference read
 * top to bottom; these pages are read in whatever order the visitor scrolls,
 * and a number on a marketing section implies a sequence that is not there.
 */
export function SectionHead({
  title,
  meta,
}: {
  title: string
  meta?: string
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-1.5 border-b-[1.5px] border-ink">
      <h2 className="flex-1 min-w-0 font-ibm-plex text-[22px] md:text-[27px] font-bold leading-tight text-ink">
        {title}
      </h2>
      {meta && (
        <span className="font-mono text-[9px] tracking-[0.11em] uppercase text-[#8C857D] whitespace-nowrap">
          {meta}
        </span>
      )}
    </div>
  )
}

/** A titled band of the page: head, optional intro, then whatever follows. */
export function Section({
  id,
  title,
  meta,
  intro,
  children,
  className,
}: {
  /** Anchor target, so a hero CTA can jump straight to the section. */
  id?: string
  title: string
  meta?: string
  intro?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <Band id={id} className={cn('flex flex-col gap-5 pt-12 md:pt-16 scroll-mt-24', className)}>
      <SectionHead title={title} meta={meta} />
      {intro && (
        <p className="font-sans text-[15px] leading-[26px] text-ink-soft max-w-[74ch]">{intro}</p>
      )}
      {children}
    </Band>
  )
}

/* -------------------------------------------------------------------------- */
/* Marks and cards                                                             */
/* -------------------------------------------------------------------------- */

export interface MarkAsset {
  src: string
  invert: boolean
}

/**
 * One logo in a ruled tile. Falls back to the first letter so a missing asset
 * leaves a deliberate-looking initial rather than a gap.
 */
export function Mark({
  mark,
  label,
  size = 'md',
}: {
  mark: MarkAsset | null
  label: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const box = { sm: 'w-[26px] h-[26px]', md: 'w-[34px] h-[34px]', lg: 'w-[52px] h-[52px]' }[size]
  const glyph = { sm: 15, md: 20, lg: 28 }[size]
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center shrink-0 bg-paper border border-[#D8D3C9] rounded-[3px]',
        box
      )}
      title={label}
    >
      {mark ? (
        <Image
          src={mark.src}
          alt=""
          aria-hidden
          width={glyph}
          height={glyph}
          className={cn('object-contain', mark.invert && 'brightness-0')}
          style={{ width: glyph, height: glyph }}
          unoptimized
        />
      ) : (
        <span className="font-mono text-[12px] font-semibold text-ink">{label.charAt(0)}</span>
      )}
    </span>
  )
}

/** The orange gradient of the hero marks: flame to peach, as the orange buttons. */
const FLAME_GRADIENT = 'bg-[linear-gradient(135deg,#FF5A0A_0%,#FF8A3D_45%,#FFD2B3_100%)]'

/** A logo in an app-icon tile: ink border, the buttons' hard shadow, a warm inside. */
function HeroTile({ mark, label, rim }: { mark: MarkAsset | null; label: string; rim: boolean }) {
  return (
    <span
      title={label}
      className={cn(
        'inline-flex shrink-0 w-14 h-14 md:w-16 md:h-16 rounded-[14px] md:rounded-[16px] border-[1.5px] border-ink shadow-[0_4px_0_0_theme(colors.ink.DEFAULT)]',
        rim ? cn(FLAME_GRADIENT, 'p-[5px]') : 'bg-white'
      )}
    >
      <span
        className={cn(
          'flex flex-1 items-center justify-center',
          rim && 'rounded-[9px] md:rounded-[11px] bg-[linear-gradient(180deg,#FFFFFF_0%,#FFF1E8_100%)]'
        )}
      >
        {mark ? (
          <Image
            src={mark.src}
            alt=""
            aria-hidden
            width={36}
            height={36}
            className={cn('object-contain w-8 h-8 md:w-9 md:h-9', mark.invert && 'brightness-0')}
            unoptimized
          />
        ) : (
          <span className="font-mono text-[16px] font-semibold text-ink">{label.charAt(0)}</span>
        )}
      </span>
    </span>
  )
}

/**
 * The hero's mark on a source's hub (antwork.pen, "Automate · agent & platform
 * mark", A2): its logo in an app tile with the orange gradient rim, the same
 * language as the orange buttons. Small marks (cards, menus) stay `Mark`: a
 * rim at 26-34px reads as a smudge.
 */
export function HeroMark({ mark, label }: { mark: MarkAsset | null; label: string }) {
  return <HeroTile mark={mark} label={label} rim />
}

/**
 * The hero's mark on a source × platform page: both in plain tiles, joined by
 * Antwork in the orange gradient, which reads as Antwork connecting them.
 */
export function HeroMarkPair({
  source,
  platform,
}: {
  source: { mark: MarkAsset | null; label: string }
  platform: { mark: MarkAsset | null; label: string }
}) {
  return (
    <span className="inline-flex items-center">
      <HeroTile mark={source.mark} label={source.label} rim={false} />
      <span aria-hidden className="h-[3px] w-3 md:w-4 bg-[linear-gradient(90deg,#FFD2B3,#FF6D1F)]" />
      <span
        aria-hidden
        className={cn('inline-flex shrink-0 w-9 h-9 md:w-10 md:h-10 rounded-full border-[1.5px] border-ink p-[3px]', FLAME_GRADIENT)}
      >
        <span className="flex flex-1 items-center justify-center rounded-full bg-white">
          <Image src="/logo.svg" alt="" width={18} height={18} className="w-4 h-4 md:w-[18px] md:h-[18px]" />
        </span>
      </span>
      <span aria-hidden className="h-[3px] w-3 md:w-4 bg-[linear-gradient(90deg,#FF6D1F,#FFD2B3)]" />
      <HeroTile mark={platform.mark} label={platform.label} rim={false} />
    </span>
  )
}

/**
 * A card in one of the eight-up grids. Flat by the `app-surface` rule; the
 * flame edge on hover is the whole affordance, and it is enough because the
 * arrow moves with it.
 */
export function CardLink({
  href,
  name,
  mark,
  lines,
  accentLine,
  cta,
}: {
  href: string
  name: string
  mark: MarkAsset | null
  lines: string[]
  accentLine?: string
  cta?: string
}) {
  return (
    <Link
      href={href as never}
      className="group flex flex-col gap-3.5 p-5 bg-paper border border-rule rounded-[4px] hover:border-ink transition-colors"
    >
      <span className="flex items-center gap-2.5">
        <Mark mark={mark} label={name} size="md" />
        <span className="font-sans text-[15.5px] font-semibold text-ink group-hover:text-flame transition-colors">
          {name}
        </span>
      </span>

      <span className="flex flex-col gap-1">
        {lines.map((line) => (
          <span
            key={line}
            className="font-mono text-[10px] tracking-[0.1em] uppercase text-[#8C857D]"
          >
            {line}
          </span>
        ))}
        {accentLine && (
          <span className="font-mono text-[10px] tracking-[0.1em] uppercase text-flame">
            {accentLine}
          </span>
        )}
      </span>

      {cta && (
        <span className="mt-auto inline-flex items-center gap-1.5 font-sans text-[12.5px] font-semibold text-flame">
          {cta}
          <ArrowRight
            aria-hidden="true"
            className="w-3 h-3 group-hover:translate-x-0.5 transition-transform"
            strokeWidth={2.5}
          />
        </span>
      )}
    </Link>
  )
}

/* -------------------------------------------------------------------------- */
/* Terminal slab                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The ink slab that holds a command or a value to paste.
 *
 * Band header naming what the thing is, ink body holding it — the same shape
 * `/docs` uses for a code block, so a reader crossing from `/automate/cursor`
 * to `/docs/mcp/cursor` does not meet a second treatment of the same idea.
 */
export function CommandSlab({
  label,
  children,
  footnote,
  copy,
}: {
  label: string
  children: React.ReactNode
  footnote?: string
  /** What Copy puts on the clipboard: the bare value, without the `$` prompt. */
  copy?: { value: string; label: string; copiedLabel: string }
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="border-[1.5px] border-ink rounded-[4px] overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-band border-b border-[#D8D3C9]">
          <span className="font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
            {label}
          </span>
          {copy ? (
            <CopyButton
              value={copy.value}
              label={copy.label}
              copiedLabel={copy.copiedLabel}
              className="text-ink-soft hover:text-ink"
            />
          ) : (
            <span className="flex gap-1.5" aria-hidden="true">
              <span className="w-[6px] h-[6px] rounded-full bg-[#D8D3C9]" />
              <span className="w-[6px] h-[6px] rounded-full bg-[#D8D3C9]" />
              <span className="w-[6px] h-[6px] rounded-full bg-flame" />
            </span>
          )}
        </div>
        <pre className="px-4 py-3.5 bg-ink font-mono text-[12.5px] leading-[21px] text-paper whitespace-pre-wrap break-all">
          <code>{children}</code>
        </pre>
      </div>
      {footnote && (
        <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{footnote}</span>
      )}
    </div>
  )
}

/**
 * Three install shapes, three renderings.
 *
 * A `command` is a terminal line, a `paste` is a value you copy, and a
 * `deeplink` is a button. Folding the third into the second is what produced a
 * `cursor://...<base64>` string sitting behind a `$` prompt as though it were
 * something to type.
 *
 * The client hub and every leaf under it rendered their own copy of this. They
 * had already drifted — same markup, different labels object — so it lives
 * here now and takes the labels it needs as a typed shape.
 */
export interface InstallLabels {
  oneCommand: string
  onePaste: string
  oneClick: string
  installButton: (client: string) => string
  deeplinkNote: string
  copy: string
  copied: string
}

export function InstallBlock({
  facts,
  labels,
}: {
  facts: {
    name: string
    installKind: 'command' | 'paste' | 'deeplink'
    install: string
    deeplinkUrl?: string
  }
  labels: InstallLabels
}) {
  if (facts.installKind === 'deeplink') {
    return (
      <div className="flex flex-col gap-3 p-5 bg-band border-[1.5px] border-ink rounded-[4px]">
        <span className="font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
          {labels.oneClick}
        </span>
        <a
          href={facts.deeplinkUrl}
          className={raisedButtonClass('primary', 'md', 'self-start')}
        >
          {labels.installButton(facts.name)}
          <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
        </a>
        <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
          {labels.deeplinkNote}
        </span>
      </div>
    )
  }

  return (
    <CommandSlab
      label={facts.installKind === 'command' ? labels.oneCommand : labels.onePaste}
      copy={{ value: facts.install, label: labels.copy, copiedLabel: labels.copied }}
    >
      {facts.installKind === 'command' ? <span className="text-flame">$ </span> : null}
      {facts.install}
    </CommandSlab>
  )
}

/* -------------------------------------------------------------------------- */
/* Footers of a page                                                           */
/* -------------------------------------------------------------------------- */

export function OnwardLinks({
  label,
  links,
}: {
  label: string
  links: { href: string; label: string }[]
}) {
  return (
    <Band className="flex flex-col gap-4 pt-12 pb-20 md:pt-16 md:pb-24">
      <div className="flex items-center gap-4">
        <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {label}
        </span>
        <span className="grow h-px bg-rule" />
      </div>
      <div className="flex flex-wrap gap-2.5">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href as never}
            className={raisedButtonClass('neutral', 'sm')}
          >
            {link.label}
            <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-flame" strokeWidth={2.5} />
          </Link>
        ))}
      </div>
    </Band>
  )
}

/**
 * A CTA that can point at the page itself. next-intl's Link localises every
 * href, and an in-page anchor like `#connect` must stay a plain same-page jump,
 * so those render as an <a>.
 */
function CtaLink({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  // In-page jumps and app deeplinks (cursor://, vscode:) are plain anchors;
  // the locale-aware Link would prefix them.
  if (href.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(href)) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    )
  }
  return (
    <Link href={href as never} className={className}>
      {children}
    </Link>
  )
}

