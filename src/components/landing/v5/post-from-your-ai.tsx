'use client'

import { useState } from 'react'
import Image from 'next/image'
import { ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { cn } from '@/lib/utils'

export interface PostFromAiPlatform {
  platform: string
  name: string
  logo: string
  href: string
  /** "Setup and prompts" on a client × network page, else where the client's hub covers it. */
  detail: string
}

export interface PostFromAiClient {
  key: string
  name: string
  logo: string
  /** How it connects, in one line. */
  line: string
  hubHref: string
  setup: string
  panelTitle: string
  panelSub: string
  platforms: PostFromAiPlatform[]
}

/**
 * The landing's "post from your AI" section: pick an assistant on the left,
 * see every network it posts to on the right, each linking to that client ×
 * network page (or the network's own page where no pair page exists), which
 * hands visitors to the /automate pages one click earlier. Every panel is in
 * the HTML, the closed ones
 * `hidden`, so crawlers follow every client × network link, not only the
 * first client's.
 */
export function PostFromYourAi({ clients, pickerLabel }: { clients: PostFromAiClient[]; pickerLabel: string }) {
  const [open, setOpen] = useState(0)
  const [picking, setPicking] = useState(false)
  const current = clients[open]

  return (
    <div className="flex flex-col overflow-hidden rounded-[10px] border border-rule bg-white text-left lg:flex-row">
      {/* Phones: a picker. A tab row hid every client past the third off-screen. */}
      <div className="border-b border-rule bg-band lg:hidden">
        <button
          type="button"
          aria-expanded={picking}
          aria-controls="post-from-ai-picker"
          onClick={() => setPicking((v) => !v)}
          className="flex w-full items-center gap-3 px-4 py-3 text-left"
        >
          <ClientLogo logo={current.logo} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-muted">{pickerLabel}</span>
            <span className="text-[15px] font-semibold text-ink">{current.name}</span>
          </span>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-ink transition-transform', picking && 'rotate-180')} aria-hidden />
        </button>
        {picking && (
          <ul id="post-from-ai-picker" className="border-t border-rule bg-white">
            {clients.map((x, i) => (
              <li key={x.key}>
                <button
                  type="button"
                  aria-pressed={i === open}
                  onClick={() => {
                    setOpen(i)
                    setPicking(false)
                  }}
                  className="flex w-full items-center gap-3 border-b border-rule px-4 py-2.5 text-left last:border-b-0"
                >
                  <ClientLogo logo={x.logo} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[14px] font-semibold text-ink">{x.name}</span>
                    <span className="text-[12px] text-ink-soft">{x.line}</span>
                  </span>
                  {i === open && <Check className="h-4 w-4 shrink-0 text-ink" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div
        role="tablist"
        aria-orientation="vertical"
        className="hidden w-[340px] shrink-0 flex-col border-r border-rule bg-band lg:flex"
      >
        {clients.map((x, i) => {
          const selected = i === open
          return (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`post-from-ai-${x.key}`}
              onClick={() => setOpen(i)}
              className={cn(
                'flex h-[84px] w-full items-center gap-3.5 border-b border-rule px-5 text-left transition-colors last:border-b-0',
                selected ? 'bg-white shadow-[inset_3px_0_0_0_theme(colors.ink.DEFAULT)]' : 'hover:bg-white/60'
              )}
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-band">
                <Image src={x.logo} alt="" width={24} height={24} className="h-6 w-6 object-contain" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="whitespace-nowrap text-[16px] font-semibold text-ink">{x.name}</span>
                <span className="text-[12px] leading-[1.35] text-ink-soft">{x.line}</span>
              </span>
              <ChevronRight className={cn('h-4 w-4 shrink-0', selected ? 'text-ink' : 'text-ink-muted')} aria-hidden />
            </button>
          )
        })}
      </div>

      {clients.map((c, i) => (
        <div
          key={c.key}
          id={`post-from-ai-${c.key}`}
          role="tabpanel"
          hidden={i !== open}
          className="flex-1 flex-col gap-6 p-5 md:p-8 [&:not([hidden])]:flex"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex flex-1 flex-col gap-1">
              <h3 className="text-[22px] font-semibold leading-tight text-ink md:text-[24px]">{c.panelTitle}</h3>
              <p className="text-[14px] leading-[1.5] text-ink-soft">{c.panelSub}</p>
            </div>
            <Link
              href={c.hubHref as never}
              className={raisedButtonClass(
                'primary',
                'md',
                'w-fit shrink-0 bg-[linear-gradient(135deg,#FF5A0A_0%,#FF8A3D_55%,#FFB98A_100%)] text-ink'
              )}
            >
              {c.setup}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {c.platforms.map((p) => (
              <li key={p.platform}>
                <Link
                  href={p.href as never}
                  className="group flex h-[60px] items-center gap-3 rounded-[8px] border border-rule bg-white px-3.5 transition-colors hover:border-ink"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] bg-band">
                    <Image src={p.logo} alt="" width={20} height={20} className="h-5 w-5 object-contain" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14px] font-semibold text-ink">{p.name}</span>
                    <span className="truncate text-[11.5px] text-ink-muted">{p.detail}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-ink-muted group-hover:text-ink" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function ClientLogo({ logo }: { logo: string }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-rule bg-white">
      <Image src={logo} alt="" width={20} height={20} className="h-5 w-5 object-contain" />
    </span>
  )
}
