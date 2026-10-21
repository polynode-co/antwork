'use client'

import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, Circle, CircleCheck, CircleDot, Copy, Info, RotateCcw } from 'lucide-react'
import { CopyButton } from '@/components/docs/copy-button'
import { ConnectCta } from '@/components/automate/connect-cta'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { ANTWORK_MCP_URL, CLAUDE_AI_ADD_CONNECTOR_URL } from '@/lib/mcp-install'
import {
  PHONE_MEDIA_QUERY,
  RETURN_STEP,
  SETUP_STEPS,
  claimReturnViewed,
  clearSetupStarted,
  readSetupStarted,
  stuckItems,
  type SetupStart,
  type SetupStep,
  type StuckItem,
} from '@/lib/automate-setup'
import { cn } from '@/lib/utils'
import type { AutomationLocale } from '@/lib/automation-pages'

/**
 * The Claude setup card on an /automate leaf, in two states (antwork.pen,
 * "Automate leaf v3" frames, 2026-10-21).
 *
 * First visit: on a phone, the phone steps lead (copy the URL, add the
 * connector in the Claude app, sign in) with a sticky Connect bar; from `md`
 * up, the desktop card the page always had.
 *
 * Back from Claude: once the reader clicked Connect and the tab becomes
 * visible again, the card becomes a step tracker with the known stalls
 * answered in place. The flag lives in sessionStorage, so a reload in the same
 * tab keeps the tracker and a new tab starts fresh.
 */

const SURFACE = 'automate_leaf'

const L = {
  en: {
    copy: 'Copy',
    copied: 'Copied',
    phone: {
      head: 'Set up from your phone',
      time: 'About 2 min',
      step1: 'Copy Antwork’s server URL',
      step2: 'In the Claude app: Settings, Connectors, Add custom connector',
      step2Note: 'Name it Antwork and paste the URL. Keep the options Claude detects.',
      step3: 'Sign in to Antwork and approve',
      step3Note: (p: string) => `Then ask Claude to connect your ${p}.`,
    },
    plan: 'Free plan works. It allows one custom connector.',
    back: {
      bannerPhone: (copied: boolean) =>
        copied
          ? 'URL copied. Finish in the Claude app, then come back here if you get stuck.'
          : 'Finish in the Claude app, then come back here if you get stuck.',
      bannerDesktop: (copied: boolean) => (copied ? 'URL copied, claude.ai opened in a new tab' : 'claude.ai opened in a new tab'),
      head: 'Pick the step you are on',
      startOver: 'Start over',
      steps: {
        copy: (copied: boolean) => (copied ? 'Copied the URL' : 'Copy the URL'),
        add: 'Adding the connector in Claude',
        signin: 'Signing in to Antwork',
        connect: (p: string) => `Asking Claude to connect ${p}`,
      },
      addPhone: 'Settings, Connectors, Add custom connector. Name: Antwork. Paste the URL.',
      addDesktop: 'In the dialog: Name Antwork, paste the URL, Continue, Add. Keep Sign in now and Register automatically.',
      signin: 'Approve the permissions on Antwork’s page. Claude then lists Antwork’s tools.',
      connect: (p: string) => `Ask in the chat, for example: Connect my ${p} to Antwork. Claude gives you the link.`,
      stuck: (n: number) => `Stuck? These are the usual ${n === 3 ? 'three' : 'two'}`,
      items: {
        connectors: {
          q: 'I can’t find Connectors',
          a: 'In the Claude app, open Settings from your profile, then Connectors. On claude.ai it is under Customize.',
        },
        limit: {
          q: 'Claude says I’ve hit the limit',
          a: 'The free Claude plan allows one custom connector. Remove the one you don’t use, then add Antwork.',
        },
        platform: (p: string) => `${p} won’t connect`,
      },
      backToClaude: 'Back to the Claude app',
    },
  },
  es: {
    copy: 'Copiar',
    copied: 'Copiado',
    phone: {
      head: 'Configúralo desde el móvil',
      time: 'Unos 2 min',
      step1: 'Copia la URL del servidor de Antwork',
      step2: 'En la app de Claude: Ajustes, Conectores, Añadir conector personalizado',
      step2Note: 'Llámalo Antwork y pega la URL. Deja las opciones que detecta Claude.',
      step3: 'Inicia sesión en Antwork y aprueba',
      step3Note: (p: string) => `Después pide a Claude que conecte tu ${p}.`,
    },
    plan: 'Funciona con el plan gratuito, que permite un conector personalizado.',
    back: {
      bannerPhone: (copied: boolean) =>
        copied
          ? 'URL copiada. Termina en la app de Claude y vuelve aquí si te atascas.'
          : 'Termina en la app de Claude y vuelve aquí si te atascas.',
      bannerDesktop: (copied: boolean) =>
        copied ? 'URL copiada, claude.ai abierto en una pestaña nueva' : 'claude.ai abierto en una pestaña nueva',
      head: 'Elige el paso en el que estás',
      startOver: 'Empezar de nuevo',
      steps: {
        copy: (copied: boolean) => (copied ? 'URL copiada' : 'Copia la URL'),
        add: 'Añadiendo el conector en Claude',
        signin: 'Iniciando sesión en Antwork',
        connect: (p: string) => `Pidiendo a Claude que conecte ${p}`,
      },
      addPhone: 'Ajustes, Conectores, Añadir conector personalizado. Nombre: Antwork. Pega la URL.',
      addDesktop: 'En el diálogo: nombre Antwork, pega la URL, Continuar, Añadir. Deja Iniciar sesión ahora y Registrar automáticamente.',
      signin: 'Aprueba los permisos en la página de Antwork. Después Claude muestra las herramientas de Antwork.',
      connect: (p: string) => `Pídelo en el chat, por ejemplo: Conecta mi ${p} a Antwork. Claude te da el enlace.`,
      stuck: (n: number) => `¿Te has atascado? Estos son los ${n === 3 ? 'tres' : 'dos'} casos habituales`,
      items: {
        connectors: {
          q: 'No encuentro Conectores',
          a: 'En la app de Claude, abre Ajustes desde tu perfil y luego Conectores. En claude.ai está en Personalizar.',
        },
        limit: {
          q: 'Claude dice que he llegado al límite',
          a: 'El plan gratuito de Claude permite un conector personalizado. Quita el que no uses y luego añade Antwork.',
        },
        platform: (p: string) => `${p} no se conecta`,
      },
      backToClaude: 'Volver a la app de Claude',
    },
  },
} as const

type Labels = (typeof L)[AutomationLocale]

function deviceType(): 'mobile' | 'desktop' {
  return window.matchMedia(PHONE_MEDIA_QUERY).matches ? 'mobile' : 'desktop'
}

export function ClaudeLeafSetup({
  client,
  platform,
  platformName,
  prerequisite,
  locale,
  ctaLabel,
  copiedLabel,
  desktopCard,
}: {
  client: 'claude-desktop'
  platform: string
  platformName: string
  /** The platform's own gate (Instagram: Business or Creator), from `PLATFORM_ANGLE`. */
  prerequisite?: string
  locale: AutomationLocale
  /** "Connect Claude to <platform>", the hero's own label. */
  ctaLabel: string
  copiedLabel: string
  /** The desktop card, rendered by the server. */
  desktopCard: React.ReactNode
}) {
  const t = L[locale]
  const [start, setStart] = useState<SetupStart | null>(null)

  useEffect(() => {
    // On load with the flag (a reload, or a tab the phone discarded while the
    // reader was in Claude), and on every return to the tab.
    const check = () => {
      if (document.visibilityState !== 'visible') return
      const s = readSetupStarted(client)
      if (s) setStart(s)
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [client])

  const returned = start !== null
  useEffect(() => {
    if (!returned || !claimReturnViewed()) return
    trackEvent(EVENTS.SETUP_RETURN_VIEWED, { client_id: client, platform, device_type: deviceType(), surface: SURFACE })
  }, [returned, client, platform])

  if (!start) {
    return (
      <>
        <div className="md:hidden">
          <PhoneCard t={t} platformName={platformName} prerequisite={prerequisite} />
        </div>
        <div className="hidden md:block">{desktopCard}</div>
        <StickyBar>
          <ConnectCta client={client} label={ctaLabel} copiedLabel={copiedLabel} surface={SURFACE} block />
        </StickyBar>
      </>
    )
  }

  return (
    <>
      <ReturnTracker
        t={t}
        client={client}
        platform={platform}
        platformName={platformName}
        prerequisite={prerequisite}
        copied={start.copied}
        onStartOver={() => {
          clearSetupStarted()
          setStart(null)
        }}
      />
      <StickyBar>
        <a
          href={CLAUDE_AI_ADD_CONNECTOR_URL}
          target="_blank"
          rel="noopener noreferrer"
          // Same rules as ConnectCta: a real anchor tap for the universal link,
          // the clipboard write in the same tick, no preventDefault. Not
          // counted as a second attempt.
          onClick={() => {
            navigator.clipboard
              ?.writeText(ANTWORK_MCP_URL)
              // error-reporting: log-only — the clipboard is permission-gated; the URL sits in the tracker with Copy.
              .catch(() => {})
          }}
          className={raisedButtonClass('primary', 'md', 'w-full justify-center')}
        >
          {t.back.backToClaude}
          <ArrowUpRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
        </a>
      </StickyBar>
    </>
  )
}

/** The phone's primary action stays in reach while the reader scrolls. Phones only. */
function StickyBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="md:hidden fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-paper/95 backdrop-blur border-t border-rule">
      {children}
    </div>
  )
}

const cardClass = 'flex flex-col bg-paper border-[1.5px] border-ink rounded-[8px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden'

function PhoneCard({ t, platformName, prerequisite }: { t: Labels; platformName: string; prerequisite?: string }) {
  return (
    <div className={cardClass}>
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-band border-b border-[#D8D3C9]">
        <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-ink">{t.phone.head}</span>
        <span className="shrink-0 font-mono text-[10px] tracking-[0.08em] uppercase text-ink-muted">{t.phone.time}</span>
      </div>
      <ol className="flex flex-col">
        <SetupStepRow n={1} title={t.phone.step1}>
          <UrlCopyTarget copy={t.copy} copied={t.copied} />
        </SetupStepRow>
        <SetupStepRow n={2} title={t.phone.step2} note={t.phone.step2Note} />
        <SetupStepRow n={3} title={t.phone.step3} note={t.phone.step3Note(platformName)} />
      </ol>
      <div className="flex flex-col gap-1.5 px-4 py-3 border-t border-rule bg-band">
        {prerequisite ? (
          <p className="flex items-start gap-2 font-sans text-[12.5px] leading-[18px] text-ink-soft">
            <Info aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-[2px] text-flame" strokeWidth={2} />
            {prerequisite}
          </p>
        ) : null}
        <p className={cn('font-sans text-[12.5px] leading-[18px] text-ink-muted', prerequisite && 'pl-[22px]')}>{t.plan}</p>
      </div>
    </div>
  )
}

/** The URL as one big tap target: on a phone the small icon button is the hard part. */
function UrlCopyTarget({ copy, copied }: { copy: string; copied: string }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const onClick = () => {
    navigator.clipboard
      ?.writeText(ANTWORK_MCP_URL)
      .then(() => {
        setDone(true)
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => setDone(false), 1600)
      })
      // error-reporting: log-only — a blocked clipboard is the browser's call; the URL stays selectable.
      .catch(() => {})
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center justify-between gap-3 px-3.5 py-3 bg-band border border-[#D8D3C9] rounded-[4px] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
    >
      {/* Shown without the scheme so it fits a phone row; the full URL is what gets copied. */}
      <span className="min-w-0 break-all font-mono text-[14px] text-ink">{ANTWORK_MCP_URL.replace(/^https:\/\//, '')}</span>
      <span className="shrink-0 inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold text-flame">
        {done ? <Check aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} /> : <Copy aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2} />}
        {done ? copied : copy}
      </span>
    </button>
  )
}

function ReturnTracker({
  t,
  client,
  platform,
  platformName,
  prerequisite,
  copied,
  onStartOver,
}: {
  t: Labels
  client: string
  platform: string
  platformName: string
  prerequisite?: string
  copied: boolean
  onStartOver: () => void
}) {
  const [current, setCurrent] = useState<SetupStep>(RETURN_STEP)
  const currentIndex = SETUP_STEPS.indexOf(current)
  const items = stuckItems(prerequisite)

  const detail: Record<SetupStep, React.ReactNode> = {
    copy: <UrlRow t={t} />,
    add: (
      <>
        <span className="md:hidden">{t.back.addPhone}</span>
        <span className="hidden md:inline">{t.back.addDesktop}</span>
        <UrlRow t={t} />
      </>
    ),
    signin: t.back.signin,
    connect: t.back.connect(platformName),
  }

  const label = (step: SetupStep) =>
    step === 'connect'
      ? t.back.steps.connect(platformName)
      : step === 'copy'
        ? t.back.steps.copy(copied)
        : t.back.steps[step]

  const answer = (item: StuckItem): { q: string; a: string } =>
    item === 'platform' ? { q: t.back.items.platform(platformName), a: prerequisite ?? '' } : t.back.items[item]

  return (
    <div className={cardClass}>
      <p role="status" className="flex items-start gap-2 px-4 py-2.5 bg-[#EEF7EF] border-b border-[#D8D3C9] font-sans text-[13px] leading-[19px] text-ink">
        <CircleCheck aria-hidden="true" className="w-4 h-4 shrink-0 mt-[1px] text-ok" strokeWidth={2} />
        <span className="md:hidden">{t.back.bannerPhone(copied)}</span>
        <span className="hidden md:inline">{t.back.bannerDesktop(copied)}</span>
      </p>

      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-1">
        <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-ink">{t.back.head}</span>
        <button
          type="button"
          onClick={onStartOver}
          className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-mono text-[10px] tracking-[0.08em] uppercase text-ink-muted hover:text-ink transition-colors"
        >
          <RotateCcw aria-hidden="true" className="w-3 h-3" strokeWidth={2} />
          {t.back.startOver}
        </button>
      </div>

      <ol className="flex flex-col">
        {SETUP_STEPS.map((step, i) => {
          const state = i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'todo'
          const Icon = state === 'done' ? CircleCheck : state === 'current' ? CircleDot : Circle
          return (
            <li key={step} className={cn('border-t border-rule first:border-t-0', state === 'current' && 'bg-flame-tint')}>
              <button
                type="button"
                onClick={() => setCurrent(step)}
                aria-current={state === 'current' ? 'step' : undefined}
                className="w-full flex items-center gap-2.5 px-4 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40"
              >
                <Icon
                  aria-hidden="true"
                  className={cn('w-4 h-4 shrink-0', state === 'done' ? 'text-ok' : state === 'current' ? 'text-flame' : 'text-ink-faint')}
                  strokeWidth={2}
                />
                <span
                  className={cn(
                    'font-sans text-[14.5px] leading-[20px]',
                    state === 'current' ? 'font-semibold text-ink' : state === 'done' ? 'text-ink' : 'text-ink-muted'
                  )}
                >
                  {label(step)}
                </span>
              </button>
              {state === 'current' ? (
                <div className="flex flex-col gap-2 pl-[42px] pr-4 pb-3.5 -mt-1 font-sans text-[12.5px] leading-[18px] text-ink-soft">
                  {detail[step]}
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>

      <div className="flex flex-col border-t border-rule bg-band">
        <span className="px-4 pt-3 pb-1 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-ink">
          {t.back.stuck(items.length)}
        </span>
        {items.map((item) => {
          const { q, a } = answer(item)
          return (
            <details
              key={item}
              className="group border-t border-rule first-of-type:border-t-0"
              onToggle={(e) => {
                if (!e.currentTarget.open) return
                trackEvent(EVENTS.SETUP_STUCK_OPENED, { client_id: client, platform, item, device_type: deviceType(), surface: SURFACE })
              }}
            >
              <summary className="flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-sans text-[13.5px] font-medium text-ink">
                {q}
                <ChevronDown aria-hidden="true" className="w-4 h-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" strokeWidth={2} />
              </summary>
              <p className="px-4 pb-3 font-sans text-[12.5px] leading-[18px] text-ink-soft">{a}</p>
            </details>
          )
        })}
      </div>
    </div>
  )
}

function UrlRow({ t }: { t: Labels }) {
  return (
    <span className="flex items-center justify-between gap-2 pl-3 pr-2 py-1.5 bg-paper border border-rule rounded-[4px]">
      <span className="min-w-0 break-all font-mono text-[12.5px] text-ink">{ANTWORK_MCP_URL}</span>
      <CopyButton value={ANTWORK_MCP_URL} label={t.copy} copiedLabel={t.copied} iconOnly className="p-1 text-flame hover:text-ink" />
    </span>
  )
}

/** One numbered step of a setup card. Shared with the server-rendered desktop card. */
export function SetupStepRow({
  n,
  title,
  note,
  children,
}: {
  n: number
  title: string
  note?: string
  children?: React.ReactNode
}) {
  return (
    <li className="flex gap-3 px-4 py-3.5 border-t border-rule first:border-t-0">
      <span className="w-6 h-6 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[11px] font-bold text-white">
        {n}
      </span>
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="font-sans text-[14.5px] font-semibold leading-[20px] text-ink">{title}</span>
          {note && <span className="font-sans text-[12.5px] leading-[18px] text-ink-muted">{note}</span>}
        </div>
        {children}
      </div>
    </li>
  )
}
