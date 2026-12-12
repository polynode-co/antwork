import React from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import type { Accent } from '@/lib/automate-accent'
import type { MarkAsset } from '@/components/automate/automate-chrome'
import { HeroMotionSection } from '@/components/automate/hero-motion-section'

/**
 * The /automate hero for the Claude and ChatGPT pages and their combo pages:
 * option H4 in antwork.pen ("Automate hero: options"), PR #3440.
 *
 * One full first viewport, centred: the headline with the marks set inline,
 * one line of lede, the page's one action as a bare raised button, a caption
 * line, three true chips. Behind it a quiet dot grid, and every few seconds a
 * ripple of dots in the page accent spreads out from the button.
 *
 * The button needs no backdrop: its label is ink on flame (about 6.2:1; white
 * on flame is 2.8:1 and fails AA), with the ink edge and hard shadow. A paper
 * disc under it keeps the grid's dots out of the way, and the ripple only
 * becomes visible once it has left the button.
 *
 * Motion: one transform-and-opacity keyframe, 8s, on the compositor. It pauses
 * off screen (`HeroMotionSection`) and is replaced by a still ring under
 * `prefers-reduced-motion`.
 */

export const DOT_FIELD_HERO_ID = 'automate-hero'

/** A mark set inline in the headline, sized to the text. Decorative: its name follows it. */
export function InlineMark({ mark }: { mark: MarkAsset | null }) {
  if (!mark) return null
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center w-[0.92em] h-[0.92em] rounded-[0.22em] -rotate-[5deg] bg-white border-[1.5px] md:border-2 border-ink shadow-[0_4px_0_0_theme(colors.lift)]"
    >
      <Image
        src={mark.src}
        alt=""
        width={64}
        height={64}
        priority
        className={cn('w-[0.56em] h-[0.56em] object-contain', mark.invert && 'brightness-0')}
      />
    </span>
  )
}

const RIPPLE_MASK = [
  'radial-gradient(circle, #000 2px, transparent 2.5px)',
  'radial-gradient(closest-side, transparent 76%, #000 90%, transparent 100%)',
].join(',')

function Ripple({ second }: { second?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'absolute left-1/2 top-1/2 -z-10 w-[1900px] h-[1900px] rounded-full pointer-events-none',
        'animate-hero-ripple motion-reduce:animate-none group-data-[paused=true]/hero:[animation-play-state:paused]',
        second && '[animation-delay:-4s] motion-reduce:hidden'
      )}
      style={{
        background: 'linear-gradient(90deg, var(--accent-a), var(--accent-b), var(--accent-c))',
        maskImage: RIPPLE_MASK,
        WebkitMaskImage: RIPPLE_MASK,
        maskSize: '24px 24px, 100% 100%',
        WebkitMaskSize: '24px 24px, 100% 100%',
        maskRepeat: 'repeat, no-repeat',
        WebkitMaskRepeat: 'repeat, no-repeat',
        maskPosition: 'center',
        WebkitMaskPosition: 'center',
        maskComposite: 'intersect',
        WebkitMaskComposite: 'source-in',
        // The still frame under reduced motion; the keyframes override it.
        transform: 'translate(-50%,-50%) scale(.42)',
        opacity: 0.45,
      }}
    />
  )
}

export function DotFieldHero({
  accent,
  title,
  lede,
  action,
  caption,
  chips,
  facts,
}: {
  accent: Accent
  /** The h1's content, marks included. */
  title: React.ReactNode
  lede: string
  /** The one action: a bare raised button. */
  action: React.ReactNode
  /** One line under the button. */
  caption?: React.ReactNode
  /** Short, true facts; the third hides on the narrowest phones. */
  chips: readonly string[]
  /** Shown in place of the chips: the original-data block on its test pages. */
  facts?: React.ReactNode
}) {
  return (
    <HeroMotionSection
      id={DOT_FIELD_HERO_ID}
      style={{ ['--accent-a' as string]: accent[0], ['--accent-b' as string]: accent[1], ['--accent-c' as string]: accent[2] }}
      className={cn(
        'group/hero relative isolate overflow-hidden flex flex-col items-center justify-center gap-5 md:gap-6 px-5 py-12',
        'min-h-[calc(100svh-64px)] md:min-h-[calc(100svh-73px)] border-b border-rule text-center',
        'bg-paper bg-[radial-gradient(circle,#D8D2C6_1.1px,transparent_1.6px)] bg-[length:24px_24px] bg-[position:center_top]'
      )}
    >
      <h1 className="font-ibm-plex font-bold text-ink text-[38px] md:text-[76px] leading-[1.06] tracking-[-0.03em] max-w-[16ch] md:max-w-none flex flex-col items-center gap-1 md:gap-1.5">
        {title}
      </h1>
      <p className="max-w-[760px] font-sans text-[15px] md:text-[19px] leading-[1.5] text-ink-soft">{lede}</p>
      <div className="relative w-full flex flex-col items-center gap-2.5">
        <Ripple />
        <Ripple second />
        {/* Keeps the grid's dots out from under the button and its caption. */}
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -z-10 w-[560px] h-[300px] rounded-full bg-[radial-gradient(closest-side,theme(colors.paper),theme(colors.paper)_55%,transparent)] pointer-events-none"
        />
        {action}
        {caption ? <span className="font-mono text-[11px] md:text-[12px] font-semibold text-ink-muted">{caption}</span> : null}
      </div>
      {facts ?? (
      <ul className="flex flex-wrap justify-center gap-2">
        {chips.map((c, i) => (
          <li
            key={c}
            className={cn(
              'px-3 md:px-3.5 py-1.5 rounded-full bg-paper border border-rule font-sans text-[12px] md:text-[13px] font-semibold text-ink-soft',
              i === 2 && 'hidden min-[380px]:block'
            )}
          >
            {c}
          </li>
        ))}
      </ul>
      )}
    </HeroMotionSection>
  )
}

/**
 * An h1 for the dot-field hero from a page's own words: split before its last
 * "from"/"desde" into two lines ("Post to social media / from [mark]
 * Telegram"), with each named mark set before its name.
 */
export function SplitTitle({ text, marks }: { text: string; marks: { name: string; mark: MarkAsset | null }[] }) {
  const split = text.match(/^(.*)\s+(from|desde)\s+(.+)$/)
  const lines = split ? [split[1], `${split[2]} ${split[3]}`] : [text]
  const lineClass = 'inline-flex flex-wrap items-center justify-center gap-x-[0.22em]'
  return (
    <>
      {lines.map((line) => {
        const hit = marks
          .map((m) => ({ ...m, at: line.search(new RegExp(`(?<!\\w)${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`)) }))
          .find((m) => m.at >= 0 && m.mark)
        return (
          <span key={line} className={lineClass}>
            {hit ? (
              <>
                {hit.at > 0 ? line.slice(0, hit.at).trim() : null}
                <span className="inline-flex items-center gap-[0.18em]">
                  <InlineMark mark={hit.mark} />
                  {line.slice(hit.at)}
                </span>
              </>
            ) : (
              line
            )}
          </span>
        )
      })}
    </>
  )
}
