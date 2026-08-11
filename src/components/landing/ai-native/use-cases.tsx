'use client'

import React, { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import {
  Rocket,
  Building2,
  Sparkles,
  MessagesSquare,
  Briefcase,
  ArrowRight,
  Check,
  type LucideIcon,
} from 'lucide-react'

const PERSONAS = [
  { key: 'startups', slug: 'startups', Icon: Rocket },
  { key: 'creators', slug: 'content-creators', Icon: Sparkles },
  { key: 'community', slug: 'community-managers', Icon: MessagesSquare },
  { key: 'agencies', slug: 'agencies', Icon: Briefcase },
  { key: 'businesses', slug: 'businesses', Icon: Building2 },
] as const

type PersonaKey = (typeof PERSONAS)[number]['key']

const ORANGE = '#FF6D1F'
const RULE = '#E5E2DC'

/**
 * Role switcher over a single, fixed conversation panel.
 *
 * The headline is "Different jobs. Same conversation." — so the panel is the
 * constant and only its contents swap. The previous design put all five roles
 * in parallel cards, which showed five conversations and undercut the line.
 *
 * The rail items are buttons, not links, so every role's `/solutions/*` page
 * still gets a crawlable link from the row underneath the panel.
 */
export function UseCases() {
  const t = useTranslations('aiNative.useCases')
  const [active, setActive] = useState<PersonaKey>('startups')
  const headlineLines = t('headline').split('\n')
  const current = PERSONAS.find((p) => p.key === active)!

  return (
    <section
      id="use-cases"
      className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28 bg-[#FAF7F1] border-y"
      style={{ borderColor: RULE }}
    >
      <div className="max-w-[1100px] mx-auto flex flex-col gap-10 md:gap-14">
        {/* Heading */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 lg:gap-16">
          <h2 className="font-semibold text-[#1A1A1A] text-[36px] md:text-[48px] lg:text-[56px] leading-[1.1] tracking-[-0.015em]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headlineLines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </h2>
          <p className="font-sans text-[#555555] text-[15px] leading-[1.65] max-w-[380px]">
            {t('description')}
          </p>
        </div>

        <div className="flex flex-col lg:flex-row gap-5 lg:gap-7">
          {/* Role rail — horizontal scroller on mobile, vertical list from lg */}
          <div
            role="tablist"
            aria-label={t('railLabel')}
            className="flex lg:flex-col gap-2 lg:w-[290px] shrink-0 overflow-x-auto lg:overflow-visible -mx-6 px-6 lg:mx-0 lg:px-0 pb-1 lg:pb-0"
          >
            {PERSONAS.map(({ key, Icon }) => (
              <RoleTab
                key={key}
                Icon={Icon}
                label={t(`personas.${key}.label`)}
                outcome={t(`personas.${key}.outcome`)}
                selected={key === active}
                onSelect={() => setActive(key)}
                id={`role-${key}`}
                controls={`panel-${key}`}
              />
            ))}
          </div>

          {/* The conversation — one panel, contents swap */}
          <div
            role="tabpanel"
            id={`panel-${active}`}
            aria-labelledby={`role-${active}`}
            className="flex-1 min-w-0 flex flex-col bg-white border"
            style={{ borderColor: RULE }}
          >
            <div
              className="flex items-center gap-2.5 px-5 md:px-7 py-3.5 border-b"
              style={{ borderColor: RULE, backgroundColor: '#FAF7F1' }}
            >
              <current.Icon className="w-4 h-4 shrink-0" style={{ color: ORANGE }} strokeWidth={2} />
              <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
                {t(`personas.${active}.label`)}
              </span>
            </div>

            <div className="flex flex-col gap-4 px-5 md:px-7 py-6 md:py-7">
              <Bubble text={t(`personas.${active}.prompts.0`)} />

              {/* Antwork's turn */}
              <div className="flex flex-col gap-3 self-start max-w-[92%]">
                <p className="font-sans text-[14.5px] leading-[1.6] text-[#1A1A1A]">
                  {t(`personas.${active}.reply`)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <DoneChip>{t(`personas.${active}.chips.0`)}</DoneChip>
                  <DoneChip>{t(`personas.${active}.chips.1`)}</DoneChip>
                </div>
              </div>

              <Bubble text={t(`personas.${active}.prompts.1`)} />
            </div>

            <Link
              href={`/solutions/${current.slug}` as never}
              className="group mt-auto flex items-center justify-between gap-4 px-5 md:px-7 py-4 border-t hover:bg-[#FAF7F1] transition-colors"
              style={{ borderColor: RULE }}
            >
              <span className="font-sans text-[13px] font-semibold" style={{ color: ORANGE }}>
                {t('seeMore')}
              </span>
              <ArrowRight
                className="w-4 h-4 shrink-0 group-hover:translate-x-1 transition-transform"
                style={{ color: ORANGE }}
              />
            </Link>
          </div>
        </div>

        {/* Contact bar */}
        <Link
          href="/contact"
          className="group flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 md:px-8 py-6 bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] transition-colors"
        >
          <span className="flex flex-col gap-1.5">
            <span className="font-semibold text-[20px] md:text-[24px] leading-[1.2] tracking-[-0.012em] group-hover:text-[#1A1A1A] transition-colors">
              {t('contact.headline')}
            </span>
            <span className="font-sans text-[13.5px] leading-[1.55] text-[#FDFCF9]/75 group-hover:text-[#1A1A1A]/80 transition-colors">
              {t('contact.description')}
            </span>
          </span>
          <span
            className="inline-flex items-center gap-2 shrink-0 font-sans text-[13px] font-semibold group-hover:gap-3 transition-all"
            style={{ color: ORANGE }}
          >
            <span className="group-hover:text-[#1A1A1A] transition-colors">{t('contact.cta')}</span>
            <ArrowRight className="w-4 h-4 group-hover:text-[#1A1A1A] transition-colors" />
          </span>
        </Link>
      </div>
    </section>
  )
}

function RoleTab({
  Icon,
  label,
  outcome,
  selected,
  onSelect,
  id,
  controls,
}: {
  Icon: LucideIcon
  label: string
  outcome: string
  selected: boolean
  onSelect: () => void
  id: string
  controls: string
}) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls={controls}
      onClick={onSelect}
      className={`group relative flex items-start gap-3 text-left shrink-0 w-[240px] lg:w-full border px-4 py-3.5 transition-colors ${
        selected
          ? 'bg-white border-[#E5E2DC]'
          : 'bg-transparent border-transparent hover:bg-white/60'
      }`}
    >
      {/* Selected marker */}
      <span
        aria-hidden
        className="absolute left-0 top-0 bottom-0 w-[3px] transition-opacity"
        style={{ backgroundColor: ORANGE, opacity: selected ? 1 : 0 }}
      />
      <Icon
        className="w-4 h-4 mt-0.5 shrink-0 transition-colors"
        style={{ color: selected ? ORANGE : '#9A938A' }}
        strokeWidth={2}
      />
      <span className="flex flex-col gap-1 min-w-0">
        <span
          className={`font-sans text-[14px] font-semibold leading-[1.3] ${
            selected ? 'text-[#1A1A1A]' : 'text-[#555555]'
          }`}
        >
          {label}
        </span>
        <span
          className={`font-sans text-[12.5px] leading-[1.45] ${
            selected ? 'text-[#555555]' : 'text-[#8C857D]'
          }`}
        >
          {outcome}
        </span>
      </span>
    </button>
  )
}

/** What the person types. */
function Bubble({ text }: { text: string }) {
  return (
    <p className="self-end max-w-[88%] bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] leading-[1.55] px-4 py-3">
      {text}
    </p>
  )
}

/** What Antwork actually did. */
function DoneChip({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-2 border px-3 py-1.5 font-sans text-[12.5px] text-[#1A1A1A]"
      style={{ borderColor: RULE, backgroundColor: '#FAF7F1' }}
    >
      <span
        className="inline-flex items-center justify-center w-3.5 h-3.5 shrink-0"
        style={{ backgroundColor: ORANGE }}
      >
        <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />
      </span>
      {children}
    </span>
  )
}
