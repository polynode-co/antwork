'use client'

import React, { useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  Linkedin,
  Twitter,
  Instagram,
  AtSign,
  Sparkles,
  Check,
  FileText,
  ArrowUp,
  TrendingUp,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react'
import { Link } from '@/i18n/routing'

const PERSONAS = ['marketers', 'socialManagers', 'founders'] as const
type Persona = (typeof PERSONAS)[number]

export function UseCaseDemo() {
  const t = useTranslations('aiNative.useCaseDemo')
  const [active, setActive] = useState<Persona>('marketers')
  const headlineLines = t('headline').split('\n')

  return (
    <section className="px-6 md:px-12 lg:px-[72px] py-20 md:py-28 bg-[#FDFCF9]">
      <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-10 md:gap-12">
        {/* Eyebrow + headline */}
        <div className="flex flex-col items-center gap-5">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#1A1A1A]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
              {t('eyebrow')}
            </span>
            <span className="w-7 h-px bg-[#1A1A1A]" />
          </div>
          <h2 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em] max-w-[820px]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headlineLines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </h2>
        </div>

        {/* Persona selector */}
        <div
          className="flex flex-wrap items-center gap-1 p-1 bg-white border border-[#E5E2DC]"
          role="tablist"
          aria-label={t('selectorAriaLabel')}
        >
          {PERSONAS.map((p) => {
            const isActive = active === p
            return (
              <button
                key={p}
                type="button"
                onClick={() => setActive(p)}
                role="tab"
                aria-selected={isActive}
                aria-controls="use-case-chat"
                className={
                  isActive
                    ? 'px-5 py-2.5 font-sans text-[13px] font-semibold bg-[#1A1A1A] text-[#FDFCF9] transition-colors'
                    : 'px-5 py-2.5 font-sans text-[13px] font-semibold text-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors'
                }
              >
                {t(`personas.${p}.label`)}
              </button>
            )
          })}
        </div>

        {/* Subtitle for active persona */}
        <p
          key={`sub-${active}`}
          className="font-playfair italic text-[#555555] text-[16px] md:text-[18px] leading-[1.5] text-center max-w-[760px] -mt-3"
        >
          {t(`personas.${active}.subtitle`)}
        </p>

        {/* Chat conversation */}
        <div
          id="use-case-chat"
          key={`chat-${active}`}
          role="tabpanel"
          className="w-full"
        >
          <ChatFrame>
            {active === 'marketers' && <MarketersFlow />}
            {active === 'socialManagers' && <SocialManagersFlow />}
            {active === 'founders' && <FoundersFlow />}
          </ChatFrame>
        </div>

        <Link
          href="/contact"
          className="group inline-flex items-center gap-2 font-sans text-[13px] font-semibold text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
        >
          {t('outlierCta')}
          <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </section>
  )
}

// ── Chat frame primitives ─────────────────────────────────────────────

function ChatFrame({ children }: { children: React.ReactNode }) {
  const t = useTranslations('aiNative.useCaseDemo')
  return (
    <div className="w-full bg-white border border-[#E5E2DC] shadow-[0_12px_40px_-16px_rgba(26,26,26,0.18)]">
      {/* Chrome */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E2DC] bg-[#FAF7F1]">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#E5E2DC]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#E5E2DC]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#E5E2DC]" />
        </div>
        <span className="font-mono text-[10px] tracking-[0.18em] text-[#777777] uppercase">
          {t('chatLabel')}
        </span>
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#FF6D1F]">
          ANTWORK ✓
        </span>
      </div>

      {/* Messages */}
      <div className="flex flex-col gap-7 px-5 md:px-8 py-8">{children}</div>

      {/* Composer */}
      <div className="flex items-center justify-between mx-5 md:mx-8 mb-6 px-4 py-3 border border-[#E5E2DC] bg-[#FAF7F1]">
        <span className="flex-1 font-sans text-[13px] text-[#AAAAAA]">
          {t('composerPlaceholder')}
        </span>
        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#1A1A1A]">
          <ArrowUp className="w-3 h-3 text-[#FDFCF9]" strokeWidth={2.5} />
        </span>
      </div>
    </div>
  )
}

function UserTurn({
  text,
  attachment,
  attachmentMeta,
}: {
  text: string
  attachment?: string
  attachmentMeta?: string
}) {
  const t = useTranslations('aiNative.useCaseDemo')
  return (
    <div className="flex flex-col items-end gap-2">
      <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
        {t('youLabel')}
      </span>
      {attachment && (
        <div className="inline-flex items-center gap-3 px-3 py-2 bg-[#FAF7F1] border border-[#E5E2DC]">
          <span className="flex items-center justify-center w-7 h-9 bg-[#FF6D1F]">
            <FileText className="w-3.5 h-3.5 text-[#FDFCF9]" strokeWidth={2} />
          </span>
          <div className="flex flex-col">
            <span className="font-mono text-[12px] font-semibold text-[#1A1A1A]">
              {attachment}
            </span>
            {attachmentMeta && (
              <span className="font-sans text-[10px] text-[#777777]">{attachmentMeta}</span>
            )}
          </div>
        </div>
      )}
      <div className="max-w-[85%] bg-[#1A1A1A] text-[#FDFCF9] px-4 py-2.5 rounded-[14px] rounded-tr-[4px]">
        <p className="font-sans text-[14px] leading-[1.5]">{text}</p>
      </div>
    </div>
  )
}

function AITurn({
  toolCalls,
  intro,
  children,
}: {
  toolCalls: string[]
  intro: string
  children?: React.ReactNode
}) {
  const t = useTranslations('aiNative.useCaseDemo')
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#FF6D1F]">
          <Sparkles className="w-2.5 h-2.5 text-[#FDFCF9]" strokeWidth={2.5} />
        </span>
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
          {t('aiLabel')}
        </span>
      </div>

      {/* Tool call stack */}
      <div className="flex flex-col items-start gap-1.5">
        {toolCalls.map((tool, i) => {
          const isLive = i === toolCalls.length - 1
          return (
            <div
              key={`${tool}-${i}`}
              className="inline-flex items-center gap-2 px-2.5 py-1.5 bg-[#FAF7F1] border border-[#E5E2DC]"
            >
              {isLive ? (
                <span className="relative flex w-1.5 h-1.5">
                  <span className="absolute inline-flex w-full h-full rounded-full bg-[#FF6D1F] opacity-60 animate-ping" />
                  <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-[#FF6D1F]" />
                </span>
              ) : (
                <Check className="w-3 h-3 text-[#16A34A]" strokeWidth={3} />
              )}
              <span className="font-mono text-[11px] text-[#555555]">
                <span className="text-[#1A1A1A]">antwork</span>
                <span className="text-[#777777]">.</span>
                <span className="text-[#FF6D1F]">{tool}</span>
              </span>
            </div>
          )
        })}
      </div>

      <p className="font-sans text-[14px] leading-[1.55] text-[#1A1A1A] max-w-[88%]">
        {intro}
      </p>

      {children}
    </div>
  )
}

// ── Persona flows ─────────────────────────────────────────────────────

function MarketersFlow() {
  const t = useTranslations('aiNative.useCaseDemo.personas.marketers.flow')
  return (
    <>
      <UserTurn
        text={t('turn1User')}
        attachment={t('turn1Attachment')}
        attachmentMeta={t('turn1AttachmentMeta')}
      />
      <AITurn
        toolCalls={['get_post_context', 'get_engagement_history', 'create_post  ×4']}
        intro={t('turn1AiIntro')}
      >
        <MarketerCampaignCard />
      </AITurn>
      <UserTurn text={t('turn2User')} />
      <AITurn
        toolCalls={['schedule_post  ×4']}
        intro={t('turn2AiIntro')}
      >
        <MarketerScheduledCard />
      </AITurn>
    </>
  )
}

function SocialManagersFlow() {
  const t = useTranslations('aiNative.useCaseDemo.personas.socialManagers.flow')
  return (
    <>
      <UserTurn text={t('turn1User')} />
      <AITurn
        toolCalls={['list_social_accounts', 'list_posts(status=failed)', 'get_calendar']}
        intro={t('turn1AiIntro')}
      >
        <SMMQueueHealthCard />
      </AITurn>
      <UserTurn text={t('turn2User')} />
      <AITurn
        toolCalls={['retry_failed_post', 'schedule_post']}
        intro={t('turn2AiIntro')}
      >
        <SMMRecoveredCard />
      </AITurn>
    </>
  )
}

function FoundersFlow() {
  const t = useTranslations('aiNative.useCaseDemo.personas.founders.flow')
  return (
    <>
      <UserTurn text={t('turn1User')} />
      <AITurn
        toolCalls={['get_post_context', 'create_post  ×10']}
        intro={t('turn1AiIntro')}
      >
        <FounderSeriesCard />
      </AITurn>
      <UserTurn text={t('turn2User')} />
      <AITurn
        toolCalls={['create_post  (day 3 revision)', 'schedule_post  ×10']}
        intro={t('turn2AiIntro')}
      >
        <FounderScheduledCard />
      </AITurn>
    </>
  )
}

// ── Persona cards ─────────────────────────────────────────────────────

const PLATFORM_META = {
  linkedin: { Icon: Linkedin, color: '#0A66C2' },
  x: { Icon: Twitter, color: '#1A1A1A' },
  instagram: { Icon: Instagram, color: '#E1306C' },
  threads: { Icon: AtSign, color: '#1A1A1A' },
} as const

type PlatformKey = keyof typeof PLATFORM_META

function MarketerCampaignCard() {
  const t = useTranslations('aiNative.useCaseDemo.personas.marketers.flow.campaignCard')
  const platforms: PlatformKey[] = ['linkedin', 'x', 'instagram', 'threads']
  return (
    <div className="w-full mt-1 bg-[#FAF7F1] border border-[#E5E2DC]">
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-[#E5E2DC]">
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#1A1A1A] uppercase">
          {t('title')}
        </span>
        <span className="font-mono text-[11px] text-[#777777]">{t('meta')}</span>
      </div>

      {/* 2x2 platform tile grid */}
      <div className="grid grid-cols-1 md:grid-cols-2">
        {platforms.map((p, i) => {
          const { Icon, color } = PLATFORM_META[p]
          const isRightCol = i % 2 === 1
          const isTopRow = i < 2
          return (
            <div
              key={p}
              className="flex flex-col gap-2.5 p-5"
              style={{
                borderRight: !isRightCol ? '1px solid #E5E2DC' : undefined,
                borderBottom: isTopRow ? '1px solid #E5E2DC' : undefined,
              }}
            >
              <div className="flex items-center gap-2.5">
                <Icon className="w-4 h-4" style={{ color }} />
                <span className="font-sans text-[13px] font-bold text-[#1A1A1A]">
                  {t(`platforms.${p}.name`)}
                </span>
              </div>
              <span className="font-sans text-[9px] font-bold tracking-[0.2em] text-[#FF6D1F]">
                {t(`platforms.${p}.format`)}
              </span>
              <p className="font-playfair italic text-[13px] leading-[1.45] text-[#1A1A1A]">
                &ldquo;{t(`platforms.${p}.hook`)}&rdquo;
              </p>
            </div>
          )
        })}
      </div>

      {/* Insight bar */}
      <div className="flex items-start gap-2.5 px-5 py-3 bg-white border-t border-[#E5E2DC]">
        <TrendingUp className="w-3.5 h-3.5 text-[#FF6D1F] mt-0.5 shrink-0" />
        <p className="font-sans text-[12px] text-[#1A1A1A] leading-[1.5]">
          {t('insight')}
        </p>
      </div>
    </div>
  )
}

function MarketerScheduledCard() {
  const t = useTranslations('aiNative.useCaseDemo.personas.marketers.flow.scheduledCard')
  const platforms: PlatformKey[] = ['linkedin', 'x', 'instagram', 'threads']
  return (
    <div className="w-full mt-1 bg-[#FAF7F1] border border-[#E5E2DC]">
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-[#E5E2DC]">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
          <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#16A34A] uppercase">
            {t('badge')}
          </span>
        </div>
        <span className="font-mono text-[11px] text-[#777777]">{t('meta')}</span>
      </div>

      <div className="flex flex-col items-center gap-1 px-5 py-5 border-b border-[#E5E2DC]">
        <span className="font-sans text-[10px] font-bold tracking-[0.28em] text-[#777777] uppercase">
          {t('dayLabel')}
        </span>
        <span className="font-playfair text-[40px] font-semibold text-[#FF6D1F] leading-none tracking-[-0.02em]">
          09:00 ET
        </span>
      </div>

      {platforms.map((p, i) => {
        const { Icon, color } = PLATFORM_META[p]
        const isLast = i === platforms.length - 1
        return (
          <div
            key={p}
            className="flex items-center justify-between px-5 py-3"
            style={{ borderBottom: !isLast ? '1px solid #E5E2DC' : undefined }}
          >
            <div className="flex items-center gap-3">
              <Icon className="w-4 h-4" style={{ color }} />
              <span className="font-sans text-[13px] text-[#1A1A1A]">
                {t(`platforms.${p}`)}
              </span>
            </div>
            <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#16A34A]">
              SCHEDULED ✓
            </span>
          </div>
        )
      })}
    </div>
  )
}

function SMMQueueHealthCard() {
  const t = useTranslations('aiNative.useCaseDemo.personas.socialManagers.flow.queueCard')
  return (
    <div className="w-full mt-1 bg-[#FAF7F1] border border-[#E5E2DC]">
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-[#E5E2DC]">
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#1A1A1A] uppercase">
          {t('title')}
        </span>
        <span className="font-mono text-[11px] text-[#777777]">{t('meta')}</span>
      </div>

      {/* Failed alert */}
      <div className="flex items-start gap-3 px-5 py-4 bg-[#FFF4E8] border-b border-[#E5E2DC]">
        <AlertTriangle className="w-4 h-4 text-[#FF6D1F] mt-0.5 shrink-0" />
        <div className="flex flex-col gap-1 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-sans text-[9px] font-bold tracking-[0.2em] text-[#FF6D1F]">
              {t('failed.label')}
            </span>
            <Linkedin className="w-3 h-3 text-[#0A66C2]" />
            <span className="font-mono text-[10px] text-[#777777]">
              {t('failed.meta')}
            </span>
          </div>
          <p className="font-sans text-[13px] font-medium text-[#1A1A1A] leading-[1.4]">
            {t('failed.text')}
          </p>
          <p className="font-mono text-[11px] text-[#555555] mt-1">
            {t('failed.cause')}
          </p>
        </div>
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#FF6D1F] uppercase shrink-0 self-center">
          {t('failed.cta')} →
        </span>
      </div>

      {/* Healthy rows */}
      {(['scheduled1', 'scheduled2', 'scheduled3'] as const).map((k, i, arr) => (
        <div
          key={k}
          className="flex items-center gap-3 px-5 py-3"
          style={{ borderBottom: i < arr.length - 1 ? '1px solid #E5E2DC' : undefined }}
        >
          <span className="font-sans text-[9px] font-bold tracking-[0.2em] text-[#16A34A] w-[78px] shrink-0">
            {t(`${k}.status`)}
          </span>
          <span className="flex items-center justify-center w-3.5 h-3.5">
            {k === 'scheduled2' ? (
              <Twitter className="w-3.5 h-3.5 text-[#1A1A1A]" />
            ) : (
              <Linkedin className="w-3.5 h-3.5 text-[#0A66C2]" />
            )}
          </span>
          <p className="flex-1 font-sans text-[13px] text-[#1A1A1A] truncate">
            {t(`${k}.text`)}
          </p>
          <span className="font-mono text-[11px] text-[#777777]">
            {t(`${k}.when`)}
          </span>
        </div>
      ))}
    </div>
  )
}

function SMMRecoveredCard() {
  const t = useTranslations('aiNative.useCaseDemo.personas.socialManagers.flow.recoveredCard')
  const days = ['mon', 'tue', 'wed', 'thu', 'fri'] as const
  return (
    <div className="w-full mt-1 bg-[#FAF7F1] border border-[#E5E2DC]">
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-[#E5E2DC]">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
          <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#16A34A] uppercase">
            {t('badge')}
          </span>
        </div>
        <span className="font-mono text-[11px] text-[#777777]">{t('meta')}</span>
      </div>

      {/* Mini week strip */}
      <div className="grid grid-cols-5 border-b border-[#E5E2DC]">
        {days.map((d, i) => {
          const isTarget = d === 'thu'
          const wasOriginal = d === 'wed'
          return (
            <div
              key={d}
              className="flex flex-col items-center gap-1.5 py-4 px-2"
              style={{
                borderRight: i < days.length - 1 ? '1px solid #E5E2DC' : undefined,
                backgroundColor: isTarget ? '#FFF1E7' : undefined,
                opacity: wasOriginal ? 0.4 : 1,
              }}
            >
              <span className="font-mono text-[10px] font-semibold tracking-[0.15em] text-[#777777] uppercase">
                {t(`days.${d}.label`)}
              </span>
              <span
                className="font-playfair text-[20px] font-semibold"
                style={{ color: isTarget ? '#FF6D1F' : '#1A1A1A' }}
              >
                {t(`days.${d}.date`)}
              </span>
              {isTarget && (
                <div className="flex items-center gap-1.5 mt-1">
                  <CalendarClock className="w-2.5 h-2.5 text-[#FF6D1F]" />
                  <span className="font-mono text-[9px] font-semibold text-[#FF6D1F]">
                    {t('targetTime')}
                  </span>
                </div>
              )}
              {wasOriginal && (
                <span className="font-mono text-[9px] font-semibold text-[#777777] uppercase">
                  {t('movedLabel')}
                </span>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex items-start gap-2.5 px-5 py-3 bg-white">
        <TrendingUp className="w-3.5 h-3.5 text-[#FF6D1F] mt-0.5 shrink-0" />
        <p className="font-sans text-[12px] text-[#1A1A1A] leading-[1.5]">
          {t('insight')}
        </p>
      </div>
    </div>
  )
}

function FounderSeriesCard() {
  const t = useTranslations('aiNative.useCaseDemo.personas.founders.flow.seriesCard')
  const days = ['d1', 'd2', 'd3', 'd4', 'd5'] as const
  return (
    <div className="w-full mt-1 bg-[#FAF7F1] border border-[#E5E2DC]">
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-[#E5E2DC]">
        <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#1A1A1A] uppercase">
          {t('title')}
        </span>
        <span className="font-mono text-[11px] text-[#777777]">{t('meta')}</span>
      </div>

      <div className="flex flex-col">
        {days.map((d, i) => {
          const isLast = i === days.length - 1
          return (
            <div
              key={d}
              className="flex items-start gap-4 px-5 py-4"
              style={{ borderBottom: !isLast ? '1px solid #E5E2DC' : undefined }}
            >
              <div className="flex flex-col items-center gap-0.5 w-[60px] shrink-0">
                <span className="font-mono text-[9px] font-bold tracking-[0.18em] text-[#777777]">
                  {t(`${d}.day`)}
                </span>
                <span className="font-playfair text-[20px] font-semibold text-[#FF6D1F] leading-none">
                  {t(`${d}.date`)}
                </span>
                <span className="font-mono text-[9px] text-[#777777] uppercase">
                  {t(`${d}.weekday`)}
                </span>
              </div>
              <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                <span className="font-sans text-[9px] font-bold tracking-[0.2em] text-[#1A1A1A] uppercase">
                  {t(`${d}.angle`)}
                </span>
                <p className="font-playfair italic text-[14px] leading-[1.4] text-[#1A1A1A]">
                  &ldquo;{t(`${d}.hook`)}&rdquo;
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 self-center">
                <Linkedin className="w-3.5 h-3.5 text-[#0A66C2]" />
                <Twitter className="w-3.5 h-3.5 text-[#1A1A1A]" />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function FounderScheduledCard() {
  const t = useTranslations('aiNative.useCaseDemo.personas.founders.flow.scheduledCard')
  const days = ['tue', 'wed', 'thu', 'fri', 'sat'] as const
  return (
    <div className="w-full mt-1 bg-[#FAF7F1] border border-[#E5E2DC]">
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-[#E5E2DC]">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
          <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#16A34A] uppercase">
            {t('badge')}
          </span>
        </div>
        <span className="font-mono text-[11px] text-[#777777]">{t('meta')}</span>
      </div>

      <div className="grid grid-cols-5">
        {days.map((d, i) => (
          <div
            key={d}
            className="flex flex-col items-center gap-2 py-5 px-2"
            style={{ borderRight: i < days.length - 1 ? '1px solid #E5E2DC' : undefined }}
          >
            <span className="font-mono text-[10px] font-bold tracking-[0.15em] text-[#777777] uppercase">
              {t(`days.${d}.label`)}
            </span>
            <span className="font-playfair text-[22px] font-semibold text-[#1A1A1A] leading-none">
              {t(`days.${d}.date`)}
            </span>
            <span className="font-mono text-[10px] font-semibold text-[#FF6D1F]">
              09:00 ET
            </span>
            <div className="flex items-center gap-1 mt-1">
              <Linkedin className="w-3 h-3 text-[#0A66C2]" />
              <Twitter className="w-3 h-3 text-[#1A1A1A]" />
            </div>
            <span className="font-mono text-[9px] font-bold tracking-[0.18em] text-[#16A34A]">
              ✓
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-start gap-2.5 px-5 py-3 bg-white border-t border-[#E5E2DC]">
        <TrendingUp className="w-3.5 h-3.5 text-[#FF6D1F] mt-0.5 shrink-0" />
        <p className="font-sans text-[12px] text-[#1A1A1A] leading-[1.5]">
          {t('insight')}
        </p>
      </div>
    </div>
  )
}
