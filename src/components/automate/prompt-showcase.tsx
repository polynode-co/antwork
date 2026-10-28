'use client'

import React from 'react'
import Image from 'next/image'
import { CalendarRange, ChartNoAxesColumn, Check, Info, LoaderCircle, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformLogo } from '@/lib/platform-utils'
import { PROMPT_DEMO, type DemoConversation, type DemoGroup, type DemoResult } from './prompt-showcase-content'

/** Milliseconds per typed character. */
const TYPE_MS = 9
/** Pause between the typed request and its send. */
const SEND_MS = 450
/** Between one Antwork step and the next. */
const TOOL_MS = 650
/** How long a finished conversation stays before the next request. */
const RESULT_MS = 4500

const GROUP_ICON = { plan: CalendarRange, publish: Send, learn: ChartNoAxesColumn } as const

export interface PromptShowcaseLabels {
  groups: Record<DemoGroup, string>
  newChat: string
  /** The empty input once a request has been sent: "Ask {client} anything". */
  ask: string
  connected: string
  /** "{n} of {total}": a template, since a server page cannot hand a function to this component. */
  of: string
}

type Phase = 'typing' | 'tools' | 'result'

/**
 * "What you can ask" on an /automate/<client> page (antwork.pen, "Automate band
 * v3 · type → result", chat and terminal): a request types into the client's
 * own input, is sent, Antwork's steps tick through, and the result lands, one
 * draft per account or a short answer. Then the next request, Plan → Publish →
 * Learn, until the visitor picks a tab or a dot, which stops on that one.
 *
 * A chat app gets the chat window, a coding tool or agent the terminal. It is a
 * demo for a labelled example account; nothing here sends anything. With
 * reduced motion each conversation appears finished and never advances.
 */
export function PromptShowcase({
  variant,
  locale,
  clientName,
  clientLogo,
  labels,
}: {
  variant: 'chat' | 'terminal'
  locale: 'en' | 'es'
  clientName: string
  clientLogo: { src: string; invert: boolean } | null
  labels: PromptShowcaseLabels
}) {
  const demo = PROMPT_DEMO[locale]
  const keys = Object.keys(demo.groups) as DemoGroup[]
  const flat = keys.flatMap((g) => demo.groups[g].map((_, i) => ({ group: g, index: i })))

  const [pos, setPos] = React.useState(0)
  const [phase, setPhase] = React.useState<Phase>('typing')
  const [shown, setShown] = React.useState(0)
  const [tools, setTools] = React.useState(0)
  const [picked, setPicked] = React.useState(false)

  const { group, index } = flat[pos]
  const convo = demo.groups[group][index]
  const text = convo.prompt
  const count = demo.groups[group].length
  const ofLabel = (n: number, total: number) => labels.of.replace('{n}', String(n)).replace('{total}', String(total))
  const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  // One conversation: type, send, tick the steps, show the result, move on.
  React.useEffect(() => {
    if (reduced()) {
      setShown(text.length)
      setTools(convo.result.tools.length)
      setPhase('result')
      return
    }
    setPhase('typing')
    setShown(0)
    setTools(0)
    const timers: number[] = []
    const typer = window.setInterval(() => {
      setShown((n) => {
        if (n + 1 < text.length) return n + 1
        window.clearInterval(typer)
        timers.push(
          window.setTimeout(() => {
            setPhase('tools')
            convo.result.tools.forEach((_, i) => timers.push(window.setTimeout(() => setTools(i + 1), TOOL_MS * (i + 1))))
            timers.push(window.setTimeout(() => setPhase('result'), TOOL_MS * (convo.result.tools.length + 1)))
          }, SEND_MS)
        )
        return text.length
      })
    }, TYPE_MS)
    return () => {
      window.clearInterval(typer)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [pos]) // eslint-disable-line react-hooks/exhaustive-deps -- `text` and `convo` follow `pos`

  React.useEffect(() => {
    if (picked || phase !== 'result' || reduced()) return
    const id = window.setTimeout(() => setPos((p) => (p + 1) % flat.length), RESULT_MS)
    return () => window.clearTimeout(id)
  }, [phase, picked, flat.length])

  const go = (g: DemoGroup, i: number) => {
    setPicked(true)
    setPos(Math.max(0, flat.findIndex((f) => f.group === g && f.index === i)))
  }

  const sent = phase !== 'typing'
  const logo = (size: number, invert: boolean) =>
    clientLogo ? (
      <Image
        src={clientLogo.src}
        alt=""
        width={size}
        height={size}
        unoptimized
        className={cn('object-contain', invert && clientLogo.invert && 'invert')}
        style={{ width: size, height: size }}
      />
    ) : null

  const dots = (dark: boolean) => (
    <div className="flex items-center gap-1" role="tablist" aria-label={ofLabel(index + 1, count)}>
      {demo.groups[group].map((c, i) => (
        <button
          key={c.prompt}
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

  const all = keys.flatMap((g) => demo.groups[g])

  const terminalBody = (c: DemoConversation, ph: Phase, done: number) => {
    const isSent = ph !== 'typing'
    return (
      <>
        {isSent && (
          <p className="flex gap-2.5">
            <span className="font-bold text-flame" aria-hidden>&gt;</span>
            <span>{c.prompt}</span>
          </p>
        )}
        {c.result.tools.slice(0, isSent ? Math.min(done + 1, c.result.tools.length) : 0).map((tool, i) => (
          <p key={tool} className="flex gap-2.5 text-[#8E8A96]">
            <span className={i < done ? 'text-[#6FCF97]' : 'animate-pulse text-[#8E8A96]'} aria-hidden>●</span>
            <span>
              antwork · <span className="text-[#F2F0F5]">{tool}</span>
            </span>
          </p>
        ))}
        {ph === 'result' && <TerminalResult result={c.result} demo={demo} />}
      </>
    )
  }

  const chatBody = (c: DemoConversation, ph: Phase, done: number) => {
    const isSent = ph !== 'typing'
    return (
      <>
        {isSent && (
          <div className="flex justify-end">
            <p className="max-w-[85%] rounded-[16px] bg-[#ECE8E0] px-3.5 py-2.5 font-sans text-[13.5px] leading-[20px] text-ink md:max-w-[440px] md:text-[14.5px] md:leading-[21px]">
              {c.prompt}
            </p>
          </div>
        )}
        {isSent && (
          <div className="flex flex-wrap gap-2">
            {c.result.tools.slice(0, Math.min(done + 1, c.result.tools.length)).map((tool, i) => (
              <span
                key={tool}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E2DC] bg-white px-2.5 py-1 font-sans text-[11.5px] text-ink-soft"
              >
                <Image src="/logo.svg" alt="" width={11} height={11} className="h-[11px] w-[11px]" />
                {tool}
                {i < done ? (
                  <Check className="h-3 w-3 text-[#2F7D4F]" aria-hidden />
                ) : (
                  <LoaderCircle className="h-3 w-3 animate-spin text-[#8C857D]" aria-hidden />
                )}
              </span>
            ))}
          </div>
        )}
        {ph === 'result' && <ChatResult result={c.result} demo={demo} />}
      </>
    )
  }

  if (variant === 'terminal') {
    return (
      <div className="w-full max-w-[880px] overflow-hidden rounded-[10px] border border-[#2E2C33] bg-[#16151A] text-left shadow-[0_18px_40px_rgba(0,0,0,0.2)]">
        <div className="flex items-center gap-2 border-b border-[#2E2C33] bg-[#201F25] px-4 py-3">
          {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
            <span key={c} className="h-3 w-3 rounded-full" style={{ background: c }} aria-hidden />
          ))}
          <span className="hidden flex-1 text-center font-mono text-[12px] text-[#8E8A96] sm:block">~/nighthawk-pizza</span>
          <span className="flex-1 sm:hidden" />
          <div className="flex items-center gap-1" role="tablist">
            {keys.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === group}
                onClick={() => go(k, 0)}
                className={cn(
                  'rounded-[3px] px-1.5 py-0.5 font-mono text-[11px] lowercase transition-colors',
                  k === group ? 'bg-flame font-bold text-[#16151A]' : 'text-[#8E8A96] hover:text-white'
                )}
              >
                {labels.groups[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2.5 px-4 pb-4 pt-5 font-mono text-[12.5px] leading-[20px] text-[#F2F0F5] md:px-6 md:text-[13.5px] md:leading-[22px]">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {/* On a white tile: a black mark (Codex, Cursor) vanishes on the terminal. */}
            {clientLogo ? <span className="inline-flex rounded-[3px] bg-white p-[2px]">{logo(14, false)}</span> : null}
            <span className="font-semibold text-white">{clientName}</span>
            <span className="text-[#6FCF97]">· mcp: antwork ✓ {labels.connected}</span>
          </div>
          {/* Every conversation's finished state, invisible, in the same cell as
              the live one: the window is as tall as the tallest from the start,
              so nothing below it moves while it plays. */}
          <div className="grid">
            {all.map((c) => (
              <div key={c.prompt} aria-hidden className="invisible col-start-1 row-start-1 flex flex-col gap-2.5">
                {terminalBody(c, 'result', c.result.tools.length)}
              </div>
            ))}
            <div className="col-start-1 row-start-1 flex flex-col gap-2.5">{terminalBody(convo, phase, tools)}</div>
          </div>
          <span className="flex-1" />
          <div className="flex items-center gap-3 border-t border-[#2E2C33] pt-3">
            <span className="font-bold text-flame" aria-hidden>&gt;</span>
            {/* The longest request, invisible, holds the line's height (it wraps on a phone). */}
            <div className="grid flex-1">
              {all.map((c) => (
                <p key={c.prompt} aria-hidden className="invisible col-start-1 row-start-1">
                  {c.prompt}
                  <span className="ml-0.5 inline-block h-[17px] w-2" />
                </p>
              ))}
              <p className="col-start-1 row-start-1 text-[#F2F0F5]" aria-live="polite">
                {sent ? <span className="text-[#5E5A66]">{labels.ask}</span> : text.slice(0, shown)}
                {!sent && <span className="ml-0.5 inline-block h-[17px] w-2 translate-y-[3px] bg-[#F2F0F5] motion-safe:animate-pulse" aria-hidden />}
              </p>
            </div>
            {dots(true)}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full max-w-[880px] overflow-hidden rounded-[14px] border border-[#D8D3C9] bg-[#F7F5F0] text-left shadow-[0_16px_40px_rgba(26,26,26,0.08)] md:rounded-[16px]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E2DC] px-3.5 py-3 md:px-5">
        {logo(18, false)}
        <span className="font-sans text-[13px] font-semibold text-ink md:text-[14px]">{clientName}</span>
        <span className="flex-1" />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E2DC] bg-white px-2.5 py-1 font-sans text-[11px] font-semibold text-ink md:text-[12px]">
          <Image src="/logo.svg" alt="" width={13} height={13} className="h-[13px] w-[13px]" />
          Antwork
          <span className="h-1.5 w-1.5 rounded-full bg-[#2F7D4F]" aria-hidden />
        </span>
        <div className="order-last flex w-full gap-1 rounded-full bg-[#ECE8E0] p-1 md:order-none md:ml-2 md:w-auto" role="tablist">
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
                  'flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1 font-sans text-[12.5px] transition-colors md:flex-none',
                  k === group ? 'bg-white font-semibold text-ink shadow-[0_1px_3px_rgba(26,26,26,0.1)]' : 'text-ink-soft hover:text-ink'
                )}
              >
                <Icon className={cn('h-3 w-3', k === group ? 'text-flame' : 'text-[#8C857D]')} aria-hidden />
                {labels.groups[k]}
              </button>
            )
          })}
        </div>
      </div>

      {/* As in the terminal: the finished conversations reserve the height. */}
      <div className="grid px-3 pb-2 pt-4 md:px-7 md:pt-6">
        {all.map((c) => (
          <div key={c.prompt} aria-hidden className="invisible col-start-1 row-start-1 flex flex-col gap-3">
            {chatBody(c, 'result', c.result.tools.length)}
          </div>
        ))}
        <div className="col-start-1 row-start-1 flex flex-col gap-3">{chatBody(convo, phase, tools)}</div>
      </div>

      <div className="px-3 pb-3 md:px-7 md:pb-6">
        <div className="flex items-center gap-2.5 rounded-[16px] border border-[#D8D3C9] bg-white px-3.5 py-3 md:px-[18px]">
          <div className="grid flex-1 font-sans text-[15px] leading-[24px]">
            {all.map((c) => (
              <p key={c.prompt} aria-hidden className="invisible col-start-1 row-start-1">
                {c.prompt}
                <span className="ml-px inline-block h-[19px] w-[2px]" />
              </p>
            ))}
            <p className="col-start-1 row-start-1 text-ink" aria-live="polite">
              {sent ? <span className="text-[#8C857D]">{labels.ask}</span> : text.slice(0, shown)}
              {!sent && <span className="ml-px inline-block h-[19px] w-[2px] translate-y-[4px] bg-ink motion-safe:animate-pulse" aria-hidden />}
            </p>
          </div>
          {dots(false)}
        </div>
      </div>
    </div>
  )
}

type Demo = (typeof PROMPT_DEMO)['en']

function PlatformMark({ platform, size }: { platform: string; size: number }) {
  const src = getPlatformLogo(platform)
  return src ? <Image src={src} alt="" width={size} height={size} unoptimized style={{ width: size, height: size }} className="object-contain" /> : null
}

function ChatResult({ result, demo }: { result: DemoResult; demo: Demo }) {
  return (
    <div className="flex flex-col gap-3 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      {result.kind === 'drafts' ? (
        <>
          <p className="font-sans text-[13.5px] leading-[20px] text-ink md:text-[14.5px]">{result.intro}</p>
          <div className={cn('grid grid-cols-1 gap-2', result.drafts.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
            {result.drafts.map((d) => (
              <div key={d.platform} className="flex flex-col gap-1.5 rounded-[10px] border border-[#D8D3C9] bg-white p-3">
                <div className="flex items-center gap-1.5">
                  <PlatformMark platform={d.platform} size={14} />
                  <span className="font-sans text-[12px] font-bold text-ink">{demo.platformNames[d.platform]}</span>
                  <span className="ml-auto font-mono text-[10.5px] text-[#8C857D]">{d.when}</span>
                </div>
                <p className="font-sans text-[12.5px] leading-[18px] text-ink-soft">{d.text}</p>
                <span
                  className={cn(
                    'self-start rounded-full px-2 py-0.5 font-sans text-[10.5px] font-semibold',
                    d.status === 'scheduled' ? 'bg-[#E8F3EC] text-[#2F7D4F]' : 'bg-flame-tint text-flame'
                  )}
                >
                  {d.status === 'scheduled' ? `${demo.status.scheduled} · ${d.when}` : demo.status.draft}
                </span>
              </div>
            ))}
          </div>
          <p className="font-sans text-[13.5px] font-semibold leading-[20px] text-ink md:text-[14.5px]">{result.close}</p>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2 rounded-[10px] border border-[#D8D3C9] bg-white p-3">
            {result.bars.map((b, i) => (
              <div key={b.platform} className="flex items-center gap-2.5">
                <span className="flex w-[92px] items-center gap-1.5 font-sans text-[12px] text-ink-soft">
                  <PlatformMark platform={b.platform} size={13} />
                  {demo.platformNames[b.platform]}
                </span>
                <span className="h-2.5 flex-1 rounded-full bg-[#F1EEE8]">
                  <span
                    className={cn('block h-full rounded-full', i === 0 ? 'bg-flame' : 'bg-[#D8D3C9]')}
                    style={{ width: `${Math.round(b.value * 100)}%` }}
                  />
                </span>
              </div>
            ))}
          </div>
          <p className="font-sans text-[13.5px] leading-[20px] text-ink md:text-[14.5px]">{result.text}</p>
        </>
      )}
      <p className="flex items-center gap-1.5 font-sans text-[11.5px] text-[#8C857D]">
        <Info className="h-3 w-3" aria-hidden />
        {demo.example}
      </p>
    </div>
  )
}

function TerminalResult({ result, demo }: { result: DemoResult; demo: Demo }) {
  return (
    <div className="flex flex-col gap-2 pl-[18px]">
      {result.kind === 'drafts' ? (
        <>
          {result.drafts.map((d) => (
            <p key={d.platform} className="grid grid-cols-[64px_72px_minmax(0,1fr)] gap-x-3 md:grid-cols-[76px_80px_minmax(0,1fr)_auto]">
              <span className="text-[#8E8A96]">{d.when}</span>
              <span className="font-bold text-flame">{demo.platformNames[d.platform]}</span>
              <span>{d.text}</span>
              <span className="hidden text-[#8E8A96] md:inline">{d.status === 'scheduled' ? demo.status.scheduled.toLowerCase() : 'draft'}</span>
            </p>
          ))}
          <p className="-ml-[18px] pt-1">{result.close}</p>
        </>
      ) : (
        <>
          {result.bars.map((b, i) => (
            <p key={b.platform} className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3">
              <span className={i === 0 ? 'font-bold text-flame' : 'text-[#8E8A96]'}>{demo.platformNames[b.platform]}</span>
              <span className={i === 0 ? 'text-flame' : 'text-[#4A4752]'}>{'█'.repeat(Math.max(1, Math.round(b.value * 24)))}</span>
            </p>
          ))}
          <p className="-ml-[18px] pt-1">{result.text}</p>
        </>
      )}
      <p className="-ml-[18px] text-[11.5px] text-[#5E5A66]">({demo.example})</p>
    </div>
  )
}
