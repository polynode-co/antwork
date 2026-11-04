'use client'

import React from 'react'
import Image from 'next/image'
import { Pencil } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { StartLink } from '@/components/marketing/start-link'
import { getPlatformLogo } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'

const TYPE_MS = 20
/** How long a typed-out prompt stays before the next chip takes over. */
const HOLD_MS = 3500

/**
 * The hero's prompt box: a dark agent prompt that types out an example request,
 * with chips that switch the example. "Click to write your own" turns it into a
 * real field; whatever is typed there goes nowhere but the visitor's head, and
 * the way forward is the Start button beside it.
 *
 * Once a prompt is typed out, the next chip takes over after a pause, left to
 * right and round again, until the visitor picks a chip or starts writing.
 *
 * With reduced motion the prompt appears whole instead of being typed, and the
 * chips never advance on their own.
 */
export function PromptHero({
  prompts,
  placeholder,
  startLabel,
  publishesTo,
  platforms,
}: {
  prompts: { chip: string; text: string }[]
  placeholder: string
  startLabel: string
  publishesTo: string
  platforms: { id: string; name: string; href: string }[]
}) {
  const [active, setActive] = React.useState(0)
  const [shown, setShown] = React.useState(0)
  const [writing, setWriting] = React.useState(false)
  const [own, setOwn] = React.useState('')
  const [picked, setPicked] = React.useState(false)
  const inputRef = React.useRef<HTMLTextAreaElement>(null)
  const text = prompts[active]?.text ?? ''

  React.useEffect(() => {
    if (writing) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setShown(text.length)
      return
    }
    setShown(0)
    const id = window.setInterval(() => {
      setShown((n) => {
        if (n >= text.length) {
          window.clearInterval(id)
          return n
        }
        return n + 1
      })
    }, TYPE_MS)
    return () => window.clearInterval(id)
  }, [text, writing])

  React.useEffect(() => {
    if (writing || picked || prompts.length < 2 || shown < text.length) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setTimeout(() => setActive((i) => (i + 1) % prompts.length), HOLD_MS)
    return () => window.clearTimeout(id)
  }, [shown, text, writing, picked, prompts.length])

  const startWriting = () => {
    setWriting(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  return (
    <div className="isolate w-full max-w-[780px]">
      <div className="relative flex min-h-[200px] md:min-h-[220px] flex-col border-t-[3px] border-flame bg-[#1C1B19] px-5 md:px-[26px] pt-6 pb-5 text-left shadow-[0_24px_48px_rgba(26,26,26,0.25)]">
        {/* The spark lapping the box edge, and its halo (globals.css .prompt-spark). */}
        <span aria-hidden className="prompt-spark-halo pointer-events-none absolute -inset-[6px] -top-[9px] -z-10" />
        <span aria-hidden className="prompt-spark pointer-events-none absolute -inset-[2px] -top-[5px] -z-10" />
        <div className="flex items-start gap-3">
          <span className="font-mono text-[15px] leading-[22px] text-white" aria-hidden>
            ❯
          </span>
          {writing ? (
            <textarea
              ref={inputRef}
              value={own}
              onChange={(e) => setOwn(e.target.value)}
              rows={3}
              aria-label={placeholder}
              className="flex-1 resize-none bg-transparent font-mono text-[15px] leading-[22px] text-white outline-none placeholder:text-[#6B665E]"
              placeholder={text}
            />
          ) : (
            <p className="flex-1 font-mono text-[15px] leading-[22px] text-white" aria-live="polite">
              {text.slice(0, shown)}
              <span className="ml-0.5 inline-block h-[17px] w-2 translate-y-[3px] bg-flame motion-safe:animate-pulse" aria-hidden />
            </p>
          )}
          {!writing && (
            <button
              type="button"
              onClick={startWriting}
              className="hidden sm:flex shrink-0 items-center gap-1.5 text-[12px] text-[#8C857D] hover:text-white"
            >
              <Pencil className="h-3 w-3" aria-hidden />
              {placeholder}
            </button>
          )}
        </div>
        <div className="flex-1" />
        <div className="mt-6 flex flex-col-reverse gap-4 md:flex-row md:items-center md:gap-5">
          <div className="hidden flex-wrap items-center gap-x-5 gap-y-2 md:flex" role="tablist">
            {prompts.map((p, i) => (
              <button
                key={p.chip}
                type="button"
                role="tab"
                aria-selected={!writing && i === active}
                onClick={() => {
                  setWriting(false)
                  setPicked(true)
                  setActive(i)
                }}
                className={cn(
                  'font-mono text-[12px] transition-colors',
                  !writing && i === active ? 'border-l-2 border-white pl-2.5 text-white' : 'text-[#8C857D] hover:text-white'
                )}
              >
                {p.chip}
              </button>
            ))}
          </div>
          <StartLink
            placement="hero"
            label={startLabel}
            className="inline-flex w-full items-center justify-center gap-2 bg-flame px-5 py-3 text-[14px] font-semibold text-[#1C1B19] hover:bg-[#FF8A4C] md:ml-auto md:w-fit md:bg-transparent md:p-0 md:text-[13.5px] md:text-white md:hover:bg-transparent md:hover:text-flame"
          />
        </div>
      </div>
      <div className="mx-[22px] flex h-[30px] items-center justify-center gap-1.5 rounded-b-[4px] bg-[#2A2926] px-3 sm:justify-start">
        <span className="hidden text-[11px] text-[#B8B2AA] sm:inline">{publishesTo}</span>
        <span className="hidden flex-1 sm:block" />
        {platforms.map((p) => (
          <Link
            key={p.id}
            href={p.href as never}
            title={p.name}
            aria-label={p.name}
            className="flex h-[18px] w-[18px] items-center justify-center rounded-[3px] bg-white transition-transform hover:-translate-y-px"
          >
            <Image src={getPlatformLogo(p.id) ?? ''} alt="" width={12} height={12} unoptimized className="h-3 w-3 object-contain" />
          </Link>
        ))}
      </div>
    </div>
  )
}
