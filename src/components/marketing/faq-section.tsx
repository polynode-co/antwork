import React from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'

/**
 * The FAQ block, for every surface that has one.
 *
 * There were three of these — the landing page, the marketing page sections
 * used by features/solutions/tools/pricing/connect, and the compare pages — all
 * `<details>` accordions with a rotating `+`, all written separately and none
 * quite matching the others. This is the Pencil design (node `RncFo`) built
 * once.
 *
 * Two things changed with it, and both are deliberate:
 *
 * The answers are ALWAYS OPEN. An accordion asks the reader to guess which of
 * five questions is theirs before it will tell them anything, and hides the
 * copy that answers the objection they actually arrived with. Two columns make
 * that affordable: the question sits left, the answer right, so five open
 * answers cost about what five collapsed rows did.
 *
 * The questions are NUMBERED. That is not decoration — an FAQ genuinely is an
 * ordered list, most-asked first, and the index gives the reader a place to
 * come back to.
 */

export interface FaqEntry {
  question: string
  /** A node rather than a string so a caller can put a link in an answer. */
  answer: React.ReactNode
}

export function FaqSection({
  title,
  items,
  eyebrow = 'FAQ',
  link,
  id,
  className,
}: {
  title: string
  items: FaqEntry[]
  eyebrow?: string | null
  /** "Still stuck? Talk to us". Omit where the surface has its own closing CTA. */
  link?: { label: string; href: string } | null
  id?: string
  className?: string
}) {
  if (!items.length) return null

  return (
    <section id={id} className={cn('w-full flex flex-col gap-6 md:gap-[30px]', id && 'scroll-mt-24', className)}>
      <div className="flex flex-col sm:flex-row gap-4 sm:gap-10 justify-between sm:items-end">
        <div className="flex flex-col gap-2 md:gap-3 min-w-0">
          {/* `#8C857D` is the design's eyebrow grey, and the pricing page's own
              `STRIP_EYEBROW` already uses it — warmer than `ink-muted` and
              deliberately quieter than the flame eyebrow the app frame uses, so
              a marketing section marker does not compete with the headline
              under it. */}
          {eyebrow && (
            <span className="font-mono text-[11px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
              {eyebrow}
            </span>
          )}
          {/* The design sets `nowrap`; a 34px headline cannot honour that on a
              phone, so it wraps and balances instead. */}
          <h2 className="font-ibm-plex text-[26px] md:text-[34px] font-bold leading-[1.15] text-ink text-balance">
            {title}
          </h2>
        </div>

        {link && (
          <Link
            href={link.href}
            className="group inline-flex items-center gap-2 shrink-0 font-sans text-[14px] font-semibold text-flame"
          >
            {link.label}
            <ArrowRight
              className="w-[15px] h-[15px] shrink-0 transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </Link>
        )}
      </div>

      {/* The house raised surface, minus the hover lift — `raisedCardClass`
          carries motion, and a card that rises when the cursor crosses it reads
          as clickable when nothing here is. */}
      <div className="w-full flex flex-col bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
        {items.map((item, i) => (
          <div
            key={i}
            className="flex flex-col md:flex-row gap-2 md:gap-14 px-5 py-5 md:px-7 md:py-[26px] border-b border-rule last:border-b-0"
          >
            <div className="flex gap-3.5 md:w-[430px] md:shrink-0">
              <span className="font-mono text-[12px] font-semibold text-flame leading-[23px]" aria-hidden>
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3 className="flex-1 font-sans text-[17px] leading-[23px] font-semibold text-ink">
                {item.question}
              </h3>
            </div>
            <div className="flex-1 min-w-0 pl-[26px] md:pl-0">
              <p className="font-sans text-[15px] leading-[26px] text-ink-soft">{item.answer}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
