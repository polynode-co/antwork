'use client'

import React from 'react'
import Image from 'next/image'
import { CalendarRange, ChartNoAxesColumn, Check, Copy, Send } from 'lucide-react'
import { cn } from '@/lib/utils'

const TYPE_MS = 18
/** How long a typed-out prompt stays before the next one takes over. */
const HOLD_MS = 3500

export type PromptGroupKey = 'plan' | 'publish' | 'learn'

const GROUP_ICON = { plan: CalendarRange, publish: Send, learn: ChartNoAxesColumn } as const

export interface PromptShowcaseLabels {
  groups: Record<PromptGroupKey, string>
  copy: string
  copied: string
  newChat: string
  emptyTitle: string
  connected: string
  /** "{n} of {total}": a template, since a server page cannot hand a function to this component. */
  of: string
}

/**
 * "What you can ask" on an /automate/<client> page (antwork.pen, "Automate ·
 * Section - Prompts v3", alt B3 chat app and alt B2 terminal): the client's
 * own window with a prompt typing itself into it. A chat app gets the chat
 * window, a coding tool or agent the terminal.
 *
 * It types every prompt in turn, Plan → Publish → Learn, until the visitor
 * picks a tab or a dot. The one action is copying the prompt: nothing here is
 * sent anywhere. With reduced motion the prompt appears whole and stays.
 */
export function PromptShowcase({
  variant,
  clientName,
  clientLogo,
  groups,
  labels,
}: {
  variant: 'chat' | 'terminal'
  clientName: string
  clientLogo: { src: string; invert: boolean } | null
  groups: Record<PromptGroupKey, readonly string[]>
  labels: PromptShowcaseLabels
}) {
  const keys = (Object.keys(groups) as PromptGroupKey[]).filter((k) => groups[k].length > 0)
  const flat = keys.flatMap((k) => groups[k].map((_, i) => ({ group: k, index: i })))
  const [pos, setPos] = React.useState(0)
  const [shown, setShown] = React.useState(0)
  const [picked, setPicked] = React.useState(false)
  const [copied, setCopied] = React.useState(false)

  const ofLabel = (n: number, total: number) => labels.of.replace('{n}', String(n)).replace('{total}', String(total))
  const { group, index } = flat[pos] ?? { group: keys[0], index: 0 }
  const text = groups[group]?.[index] ?? ''
  const count = groups[group]?.length ?? 0

  React.useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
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
  }, [text])

  React.useEffect(() => {
    if (picked || flat.length < 2 || shown < text.length) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setTimeout(() => setPos((p) => (p + 1) % flat.length), HOLD_MS)
    return () => window.clearTimeout(id)
  }, [shown, text, picked, flat.length])

  const go = (g: PromptGroupKey, i: number) => {
    setPicked(true)
    setCopied(false)
    setPos(Math.max(0, flat.findIndex((f) => f.group === g && f.index === i)))
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // error-reporting: log-only — a blocked clipboard is the browser's
      // decision; the prompt stays on screen to select by hand.
      return
    }
    setPicked(true)
    setShown(text.length)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  const logo = clientLogo ? (
    <Image
      src={clientLogo.src}
      alt=""
      width={18}
      height={18}
      unoptimized
      className={cn('h-[18px] w-[18px] object-contain', clientLogo.invert && variant === 'terminal' && 'invert')}
    />
  ) : null

  const dots = (dark: boolean) => (
    <div className="flex items-center gap-1" role="tablist" aria-label={ofLabel(index + 1, count)}>
      {groups[group].map((p, i) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={i === index}
          aria-label={ofLabel(i + 1, count)}
          onClick={() => go(group, i)}
          className={cn(
            'h-1.5 rounded-full transition-all',
            i === index ? 'w-4 bg-flame' : cn('w-1.5', dark ? 'bg-[#4A4752] hover:bg-[#8E8A96]' : 'bg-[#D8D3C9] hover:bg-[#8C857D]')
          )}
        />
      ))}
    </div>
  )

  if (variant === 'terminal') {
    return (
      <div className="w-full max-w-[880px] overflow-hidden rounded-[10px] border border-[#2E2C33] bg-[#16151A] shadow-[0_18px_40px_rgba(0,0,0,0.2)]">
        <div className="flex items-center gap-2 border-b border-[#2E2C33] bg-[#201F25] px-4 py-3">
          {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
            <span key={c} className="h-3 w-3 rounded-full" style={{ background: c }} aria-hidden />
          ))}
          <span className="flex-1 text-center font-mono text-[12px] text-[#8E8A96]">~/my-brand</span>
          <span className="w-[52px]" aria-hidden />
        </div>
        <div className="flex flex-col gap-3.5 px-4 pb-4 pt-5 md:px-6">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
            {logo}
            <span className="font-semibold text-white">{clientName}</span>
            <span className="text-[#6FCF97]">· mcp: antwork ✓ {labels.connected}</span>
          </div>
          <div className="flex min-h-[96px] gap-2.5 rounded-[6px] border border-[#4A4752] px-4 py-3.5">
            <span className="font-mono text-[15px] font-bold leading-[24px] text-flame" aria-hidden>
              &gt;
            </span>
            <p className="flex-1 font-mono text-[14px] leading-[24px] text-[#F2F0F5] md:text-[15px]" aria-live="polite">
              {text.slice(0, shown)}
              <span className="ml-0.5 inline-block h-[18px] w-2 translate-y-[3px] bg-[#F2F0F5] motion-safe:animate-pulse" aria-hidden />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex items-center gap-1" role="tablist">
              {keys.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={k === group}
                  onClick={() => go(k, 0)}
                  className={cn(
                    'rounded-[3px] px-2 py-0.5 font-mono text-[12px] lowercase transition-colors',
                    k === group ? 'bg-flame font-bold text-[#16151A]' : 'text-[#8E8A96] hover:text-white'
                  )}
                >
                  {k === group ? '● ' : ''}
                  {labels.groups[k]}
                </button>
              ))}
            </div>
            {dots(true)}
            <span className="flex-1" />
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#4A4752] px-2.5 py-1 font-mono text-[12px] text-[#F2F0F5] hover:border-[#8E8A96]"
            >
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
              {copied ? labels.copied : labels.copy}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full max-w-[880px] overflow-hidden rounded-[14px] border border-[#D8D3C9] bg-[#F7F5F0] shadow-[0_16px_40px_rgba(26,26,26,0.08)] md:rounded-[16px]">
      <div className="flex items-center gap-2 px-3.5 py-3 md:px-5 md:py-3.5">
        {logo}
        <span className="font-sans text-[13px] font-semibold text-ink md:text-[14px]">{labels.newChat}</span>
        <span className="flex-1" />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E2DC] bg-white px-2.5 py-1 font-sans text-[11px] font-semibold text-ink md:text-[12px]">
          <Image src="/logo.svg" alt="" width={13} height={13} className="h-[13px] w-[13px]" />
          Antwork
          <span className="h-1.5 w-1.5 rounded-full bg-[#2F7D4F]" aria-hidden />
        </span>
      </div>
      <div className="flex flex-col items-center gap-3.5 px-3.5 pb-4 pt-4 md:px-10 md:pb-6 md:pt-8">
        <p className="text-center font-ibm-plex text-[20px] font-semibold leading-tight text-ink md:text-[28px]">{labels.emptyTitle}</p>
        <div className="flex w-full gap-1 rounded-full bg-[#ECE8E0] p-1 md:w-auto" role="tablist">
          {keys.map((k) => {
            const Icon = GROUP_ICON[k]
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === group}
                onClick={() => go(k, 0)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 font-sans text-[13px] transition-colors md:flex-none',
                  k === group ? 'bg-white font-semibold text-ink shadow-[0_1px_3px_rgba(26,26,26,0.1)]' : 'text-ink-soft hover:text-ink'
                )}
              >
                <Icon className={cn('h-[13px] w-[13px]', k === group ? 'text-flame' : 'text-[#8C857D]')} aria-hidden />
                {labels.groups[k]}
              </button>
            )
          })}
        </div>
      </div>
      <div className="px-3 pb-3.5 md:px-10 md:pb-9">
        <div className="flex flex-col gap-3.5 rounded-[16px] border border-[#D8D3C9] bg-white px-3.5 pb-3 pt-3.5 shadow-[0_2px_8px_rgba(26,26,26,0.06)] md:rounded-[18px] md:px-5 md:pt-[18px]">
          <p className="min-h-[72px] font-sans text-[16px] leading-[24px] text-ink md:min-h-[54px] md:text-[18px] md:leading-[27px]" aria-live="polite">
            {text.slice(0, shown)}
            <span className="ml-px inline-block h-[20px] w-[2px] translate-y-[4px] bg-ink motion-safe:animate-pulse" aria-hidden />
          </p>
          <div className="flex items-center gap-2.5">
            {dots(false)}
            <span className="hidden font-mono text-[12px] text-[#8C857D] md:inline">{ofLabel(index + 1, count)}</span>
            <span className="flex-1" />
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1.5 rounded-[9px] bg-flame px-3.5 py-2 font-sans text-[13px] font-semibold text-white hover:bg-[#FF8A4C]"
            >
              {copied ? <Check className="h-[15px] w-[15px]" aria-hidden /> : <Copy className="h-[15px] w-[15px]" aria-hidden />}
              {copied ? labels.copied : labels.copy}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
