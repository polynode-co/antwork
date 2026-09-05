'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { POST_PLATFORMS } from './posts-to-grid'
import { MCP_CLIENTS } from '@/lib/mcp-install'
import { raisedCardClass } from '@/components/ui/raised-button'
import { Play } from 'lucide-react'
import { DEMO_CHAPTERS, formatTime, requestDemo, type DemoChapterKey } from './demo-video'
import { LandingIllustration } from './illustration'

const ORANGE = '#FF6D1F'
const RULE = '#E5E2DC'
const RAIL = '#D8D3C9'

const STEP_KEYS = [
  'connectAi',
  'connectSocials',
  'learnVoice',
  'draft',
  'schedule',
  'learn',
] as const

type StepKey = (typeof STEP_KEYS)[number]

/**
 * Where each step happens in the product video. The chips under the cards
 * jump there, sound on, so a reader who wants to see a step rather than read
 * about it is two seconds from it. Two steps share a chapter on purpose: the
 * voice is learned inside the "ask" beat (the "Read 15 recent posts" tool
 * call), and both connections are the setup beat.
 */
const STEP_MOMENT: Record<StepKey, { chapter: DemoChapterKey; offset?: number }> = {
  connectAi: { chapter: 'setup', offset: 5 },
  connectSocials: { chapter: 'setup' },
  learnVoice: { chapter: 'ask', offset: 5 },
  draft: { chapter: 'ask' },
  schedule: { chapter: 'compose' },
  learn: { chapter: 'analytics' },
}

function momentOf(key: StepKey): number {
  const m = STEP_MOMENT[key]
  const chapter = DEMO_CHAPTERS.find((c) => c.key === m.chapter)
  return (chapter?.start ?? 0) + (m.offset ?? 0)
}

/* -------------------------------------------------------------------------- */
/* Corner motifs — faint line-art in the top-right of each card                */
/* -------------------------------------------------------------------------- */

const motifProps = {
  className: 'absolute top-6 right-6 pointer-events-none opacity-[0.35]',
  fill: 'none',
  stroke: ORANGE,
  'aria-hidden': true,
} as const

const MOTIFS: Record<StepKey, React.ReactNode> = {
  connectAi: (
    <svg {...motifProps} width="72" height="72" viewBox="0 0 72 72">
      <circle cx="36" cy="36" r="6" strokeWidth="1.2" />
      <circle cx="36" cy="36" r="15" strokeWidth="1" opacity="0.7" />
      <circle cx="36" cy="36" r="24" strokeWidth="1" opacity="0.4" />
    </svg>
  ),
  connectSocials: (
    <svg {...motifProps} width="72" height="72" viewBox="0 0 72 72">
      <circle cx="36" cy="12" r="4" strokeWidth="1.2" />
      <circle cx="12" cy="54" r="4" strokeWidth="1.2" />
      <circle cx="60" cy="54" r="4" strokeWidth="1.2" />
      <path d="M36 16 12 50M36 16l24 34M16 54h40" strokeWidth="1" opacity="0.55" />
    </svg>
  ),
  learnVoice: (
    <svg {...motifProps} width="80" height="64" viewBox="0 0 80 64">
      {[10, 22, 34, 46, 58, 70].map((x, i) => (
        <line
          key={x}
          x1={x}
          y1={54}
          x2={x}
          y2={54 - [18, 34, 12, 44, 26, 38][i]}
          strokeWidth="2.5"
          opacity="0.6"
        />
      ))}
    </svg>
  ),
  draft: (
    <svg {...motifProps} width="80" height="64" viewBox="0 0 80 64">
      {[12, 24, 36, 48, 60].map((y, i) => (
        <line
          key={y}
          x1="4"
          y1={y}
          x2={[74, 62, 70, 48, 34][i]}
          y2={y}
          strokeWidth="2"
          opacity={0.6 - i * 0.08}
        />
      ))}
    </svg>
  ),
  schedule: (
    <svg {...motifProps} width="76" height="64" viewBox="0 0 76 64">
      <rect x="4" y="10" width="68" height="48" strokeWidth="1.2" />
      <path d="M4 24h68M20 10V4M56 10V4" strokeWidth="1.2" opacity="0.7" />
      <rect x="30" y="34" width="14" height="12" fill={ORANGE} stroke="none" opacity="0.5" />
    </svg>
  ),
  learn: (
    <svg {...motifProps} width="72" height="72" viewBox="0 0 72 72">
      <circle
        cx="36"
        cy="36"
        r="24"
        strokeWidth="1.4"
        strokeDasharray="4 5"
        opacity="0.7"
      />
      <path d="M52 22l4 6-7 1" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  ),
}

/* -------------------------------------------------------------------------- */
/* Proof widgets — the small "this is real" strip at the bottom of each card   */
/* -------------------------------------------------------------------------- */

/**
 * A single brand mark in its own tile. `invert` marks the white-on-transparent
 * logos (ChatGPT, Windsurf) that would vanish on the light tile, so they get
 * flattened to black the same way the connect flow and top bar do it.
 */
function LogoTile({ src, name, invert }: { src: string; name: string; invert?: boolean }) {
  return (
    <span
      title={name}
      className="inline-flex items-center justify-center w-9 h-9 shrink-0 bg-[#FAF7F1] border border-[#E5E2DC]"
    >
      <Image
        src={src}
        alt={name}
        width={18}
        height={18}
        unoptimized
        className={`w-[18px] h-[18px] object-contain${invert ? ' brightness-0' : ''}`}
      />
    </span>
  )
}

/** Row of logo tiles with an optional trailing note underneath. */
function LogoRow({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      {note ? <MetaLabel>{note}</MetaLabel> : null}
    </div>
  )
}

function MetaLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#999189] uppercase">
      {children}
    </span>
  )
}

function Readout({
  label,
  value,
  spark,
}: {
  label: string
  value: string
  spark?: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-3 bg-[#FAF7F1] border border-[#E5E2DC] px-3 py-2.5">
      {spark}
      <span className="flex flex-col gap-0.5 min-w-0">
        <MetaLabel>{label}</MetaLabel>
        <span className="font-mono text-[12.5px] leading-[1.4] text-[#1A1A1A] truncate">
          {value}
        </span>
      </span>
    </div>
  )
}

function Bars() {
  return (
    <span className="flex items-end gap-[3px] h-6 shrink-0" aria-hidden>
      {[10, 20, 13, 24, 16, 21].map((h, i) => (
        <span key={i} className="w-[3px]" style={{ height: h, backgroundColor: ORANGE }} />
      ))}
    </span>
  )
}

function Loop() {
  return (
    <span
      className="inline-flex items-center justify-center w-7 h-7 shrink-0 border border-[#F7D6C1] bg-[#FFF7F2]"
      aria-hidden
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke={ORANGE} strokeWidth="1.6">
        <path d="M12 7a5 5 0 1 1-1.6-3.7" strokeLinecap="round" />
        <path d="M12 1.5V4H9.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}

/** Terminal-style prompt line with a blinking caret. */
function PromptLine({ label, status, text }: { label: string; status: string; text: string }) {
  return (
    <div className="flex flex-col gap-1.5 bg-[#FAF7F1] border border-[#E5E2DC] px-3 py-2.5">
      <span className="flex items-center gap-3">
        <MetaLabel>{label}</MetaLabel>
        <span className="flex-1 border-t border-dashed border-[#E5E2DC]" />
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase" style={{ color: ORANGE }}>
          {status}
        </span>
      </span>
      <span className="font-mono text-[12.5px] leading-[1.45] text-[#1A1A1A]">
        {text}
        <span className="inline-block w-[7px] h-[13px] ml-[3px] align-[-2px] bg-[#1A1A1A] animate-pulse" />
      </span>
    </div>
  )
}

/** Mini week strip — grey slots with three scheduled hits. */
function WeekStrip({ label, value }: { label: string; value: string }) {
  const filled = new Set([2, 7, 13, 18])
  return (
    <div className="flex flex-col gap-2 bg-[#1A1A1A] px-3 py-3">
      <span className="flex items-center justify-between">
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#8C857D] uppercase">
          {label}
        </span>
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#8C857D] uppercase">
          {value}
        </span>
      </span>
      <span className="flex items-end gap-[3px] h-7" aria-hidden>
        {Array.from({ length: 21 }).map((_, i) => (
          <span
            key={i}
            className="flex-1"
            style={{
              height: filled.has(i) ? '100%' : `${38 + ((i * 13) % 34)}%`,
              backgroundColor: filled.has(i) ? '#FDE8DA' : '#3A3630',
            }}
          />
        ))}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Step label: — STEP 01 ▬▬▬ ─ ─                                              */
/* -------------------------------------------------------------------------- */

/** "Watch · 0:24" — sends the reader into the video at this step. */
function WatchChip({ at, label }: { at: number; label: string }) {
  return (
    <button
      type="button"
      onClick={() => requestDemo({ at, sound: true })}
      className="group inline-flex items-center gap-2 self-start font-sans text-[11px] font-bold tracking-[0.22em] uppercase text-[#8C857D] transition-colors hover:text-[#1A1A1A] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#1A1A1A]"
    >
      <span
        className="inline-flex items-center justify-center w-6 h-6 border-[1.5px] border-[#1A1A1A] bg-[#FDFCF9] shadow-[0_2px_0_0_#525252] transition-transform group-hover:-translate-y-px group-active:translate-y-[1px] group-active:shadow-none"
        style={{ color: ORANGE }}
      >
        <Play className="w-[9px] h-[9px] translate-x-px" fill="currentColor" strokeWidth={0} />
      </span>
      <span>
        {label} · <span className="font-mono tabular-nums tracking-normal">{formatTime(at)}</span>
      </span>
    </button>
  )
}

function StepLabel({ index, label }: { index: number; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-4 h-px" style={{ backgroundColor: ORANGE }} />
      <span
        className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase"
        style={{ color: ORANGE }}
      >
        {label}
      </span>
      <span className="flex items-center gap-1.5" aria-hidden>
        {STEP_KEYS.map((_, i) => (
          <span
            key={i}
            className="h-px w-[9px]"
            style={{ backgroundColor: ORANGE, opacity: i <= index ? 1 : 0.28 }}
          />
        ))}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------- */

export function HowItWorks() {
  const t = useTranslations('aiNative.howItWorks')

  const rich = {
    b: (chunks: React.ReactNode) => (
      <strong className="font-semibold text-[#1A1A1A]">{chunks}</strong>
    ),
    i: (chunks: React.ReactNode) => <em className="italic">{chunks}</em>,
  }

  const widgets: Record<StepKey, React.ReactNode> = {
    connectAi: (
      <LogoRow note={t('steps.connectAi.widget.more')}>
        {MCP_CLIENTS.map((c) => (
          <LogoTile key={c.id} src={c.logo} name={c.name} invert={c.invert} />
        ))}
      </LogoRow>
    ),
    connectSocials: (
      <LogoRow note={t('steps.connectSocials.widget.more')}>
        {POST_PLATFORMS.map((p) => (
          <LogoTile key={p.slug} src={p.logo} name={p.name} />
        ))}
      </LogoRow>
    ),
    learnVoice: (
      <Readout
        label={t('steps.learnVoice.widget.label')}
        value={t('steps.learnVoice.widget.value')}
        spark={<Bars />}
      />
    ),
    draft: (
      <PromptLine
        label={t('steps.draft.widget.label')}
        status={t('steps.draft.widget.status')}
        text={t('steps.draft.widget.value')}
      />
    ),
    schedule: (
      <WeekStrip
        label={t('steps.schedule.widget.label')}
        value={t('steps.schedule.widget.value')}
      />
    ),
    learn: (
      <Readout
        label={t('steps.learn.widget.label')}
        value={t('steps.learn.widget.value')}
        spark={<Loop />}
      />
    ),
  }

  return (
    <section
      id="how-it-works"
      className="relative px-[18px] md:px-10 py-24 md:py-28 bg-[#FDFCF9] overflow-hidden"
    >
      <div className="mx-auto w-full max-w-[1280px]">
      {/* Dot grid */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none opacity-70"
        style={{
          backgroundImage: `radial-gradient(${RULE} 1px, transparent 1px)`,
          backgroundSize: '22px 22px',
        }}
      />

      <div className="relative max-w-[1100px] mx-auto">
        {/* Heading */}
        <div className="flex flex-col items-center text-center gap-5 mb-16 md:mb-20">
          <div className="flex items-center gap-3">
            <span className="w-6 h-px" style={{ backgroundColor: ORANGE }} />
            <span
              className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase"
              style={{ color: ORANGE }}
            >
              {t('eyebrow')}
            </span>
          </div>

          <h2 className="font-semibold text-[#1A1A1A] text-[36px] md:text-[48px] lg:text-[56px] leading-[1.1] tracking-[-0.015em] max-w-[820px]">
            {t.rich('headline', {
              em: (chunks) => (
                <em className="italic" style={{ color: ORANGE }}>
                  {chunks}
                </em>
              ),
            })}
          </h2>

          <p className="font-sans text-[#555555] text-[16px] leading-[1.65] max-w-[560px]">
            {t('description')}
          </p>
        </div>

        {/* The description, drawn: a chat on the left, its drafts flying into
            a calendar on the right. Sits on the section ground, so the six
            cards below read as the detail of this one picture. */}
        <LandingIllustration
          src="/illustrations/chat-to-calendar.svg"
          alt={t('illustration')}
          className="mb-16 md:mb-20"
        />

        {/* Timeline */}
        <div className="relative">
          {/* Rail */}
          <div
            aria-hidden
            className="absolute top-0 bottom-0 left-[7px] md:left-1/2 w-px border-l border-dashed"
            style={{ borderColor: RAIL }}
          />

          <div className="flex flex-col gap-10 md:gap-16">
            {STEP_KEYS.map((key, i) => {
              const isLeft = i % 2 === 0
              return (
                <div key={key} className="relative md:grid md:grid-cols-2">
                  {/* Connector */}
                  <span
                    aria-hidden
                    className={`absolute top-14 left-[7px] w-8 border-t border-dashed md:w-16 ${
                      isLeft ? 'md:left-auto md:right-1/2' : 'md:left-1/2'
                    }`}
                    style={{ borderColor: RAIL }}
                  />
                  {/* Node */}
                  <span
                    aria-hidden
                    className="absolute top-14 left-[7px] md:left-1/2 -translate-x-1/2 -translate-y-1/2 w-[14px] h-[14px] border-[1.5px] border-[#1A1A1A]"
                    style={{ backgroundColor: ORANGE }}
                  />

                  <article
                    className={`relative pl-10 md:pl-0 ${
                      isLeft ? 'md:col-start-1 md:pr-16' : 'md:col-start-2 md:pl-16'
                    }`}
                  >
                    {/* Same raised treatment as the hero cards, motion
                        included — see `raisedCardClass` in ui/raised-button. */}
                    <div
                      className={raisedCardClass(
                        'relative flex flex-col gap-4 overflow-hidden p-7 md:p-8'
                      )}
                    >
                      {MOTIFS[key]}

                      <StepLabel index={i} label={t(`steps.${key}.label`)} />

                      <h3 className="relative font-semibold text-[#1A1A1A] text-[24px] md:text-[27px] leading-[1.15] tracking-[-0.01em] max-w-[85%]">
                        {t(`steps.${key}.title`)}
                      </h3>

                      <p className="font-sans text-[15px] leading-[1.6] text-[#555555]">
                        {t.rich(`steps.${key}.body`, rich)}
                      </p>

                      <div className="mt-1">{widgets[key]}</div>

                      <WatchChip at={momentOf(key)} label={t('watch')} />
                    </div>
                  </article>
                </div>
              )
            })}
          </div>
        </div>

        {/* Cycle terminator */}
        <div className="relative flex flex-col items-center">
          <span
            aria-hidden
            className="absolute top-0 left-[7px] md:left-1/2 h-10 w-px border-l border-dashed"
            style={{ borderColor: RAIL }}
          />
          <span
            aria-hidden
            className="absolute top-10 left-[7px] md:left-1/2 -translate-x-1/2 -translate-y-1/2"
          >
            <svg width="16" height="10" viewBox="0 0 16 10" fill="none" stroke={ORANGE} strokeWidth="1.6">
              <path d="M1 1l7 7 7-7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span
            aria-hidden
            className="absolute top-[52px] left-[7px] md:left-1/2 -translate-x-1/2 w-[12px] h-[12px] border-[1.5px] border-[#1A1A1A]"
            style={{ backgroundColor: ORANGE }}
          />

          <div className="pt-[76px] flex flex-col items-center gap-4 text-center">
            <span
              className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase"
              style={{ color: ORANGE }}
            >
              {t('cycle.label')}
            </span>
            <p className="font-sans italic text-[#555555] text-[17px] md:text-[19px] leading-[1.5] max-w-[440px]">
              {t('cycle.body')}
            </p>
          </div>
        </div>
      </div>
      </div>
    </section>
  )
}
