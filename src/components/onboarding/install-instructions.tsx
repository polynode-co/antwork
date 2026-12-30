'use client'

import React, { useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Copy, Check, ChevronDown, ExternalLink, AlertTriangle, PlayCircle } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { HandoffFallback, useHandoff } from '@/components/ui/handoff'
import { activation } from '@/lib/analytics'
import { walkthroughVideoSrc } from '@/components/video/walkthrough-video'
import type { McpClientMeta, InstallMethod, WalkthroughMedia } from '@/lib/mcp-install'

/** Called when the user takes the action that hands them to the AI client.
 *  The install methods differ in what "taking it" means — opening a deeplink,
 *  copying a URL, copying a CLI command — but all of them are the same funnel
 *  step: the last thing we can observe before the third party takes over. */
export type OnInstallAttempt = (method: InstallMethod['kind']) => void

/** Copies `value` and shows "copied" for a moment. One instance can back more
 *  than one control (a command box and its icon), so either shows the tick. */
function useCopy(value: string, onCopied?: () => void) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      onCopied?.()
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // error-reporting: log-only — clipboard access is permission-gated;
      // the command stays on screen for the user to select manually.
    }
  }
  return { copied, copy }
}

function CopyButton({
  value,
  label,
  iconOnly = false,
  onCopied,
  state,
}: {
  value: string
  label: string
  iconOnly?: boolean
  onCopied?: () => void
  /** A copy state shared with another control; without it the button keeps its own. */
  state?: ReturnType<typeof useCopy>
}) {
  const t = useTranslations('aiNative.installInstructions')
  const own = useCopy(value, onCopied)
  const { copied, copy } = state ?? own
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? t('copied') : label}
      title={copied ? t('copied') : label}
      className={
        iconOnly
          ? 'inline-flex items-center justify-center w-8 h-8 border border-[#3A3A3A] hover:border-paper bg-ink/80 hover:bg-ink text-paper transition-colors'
          : 'inline-flex items-center gap-[7px] self-stretch px-[13px] py-2.5 border-l-[1.5px] border-rule-strong bg-paper hover:bg-band text-ink font-sans text-[12.5px] font-semibold transition-colors'
      }
    >
      {copied ? (
        <Check className="w-[13px] h-[13px] text-ok" />
      ) : (
        <Copy className="w-[13px] h-[13px] text-ink-warm" />
      )}
      {!iconOnly && (copied ? t('copied') : label)}
    </button>
  )
}

/** Mono caption above a value the user has to paste somewhere. */
function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-warm">
      {children}
    </span>
  )
}

/** A value plus its copy affordance, as one bordered row. The button is flush
 *  to the right edge and divided by the same rule as the border, so the row
 *  reads as a single input rather than a box with a button parked next to it. */
function CopyField({
  label,
  value,
  copyLabel,
  onCopied,
}: {
  label: string
  value: string
  copyLabel: string
  onCopied?: () => void
}) {
  return (
    <div className="flex flex-col gap-1.5 w-full">
      <FieldLabel>{label}</FieldLabel>
      <div className="flex items-stretch rounded-[4px] border-[1.5px] border-rule-strong bg-band overflow-hidden">
        <code className="flex-1 min-w-0 pl-[13px] py-2.5 self-center font-mono text-[12.5px] text-ink overflow-x-auto">
          {value}
        </code>
        <CopyButton value={value} label={copyLabel} onCopied={onCopied} />
      </div>
    </div>
  )
}

function InstallAction({
  install,
  appName,
  onAttempt,
  second = false,
}: {
  install: InstallMethod
  /** The client's name, for the line shown when its link led nowhere. */
  appName: string
  onAttempt?: OnInstallAttempt
  /** The form under a main button (`appListing`). */
  second?: boolean
}) {
  const t = useTranslations('aiNative.installInstructions')
  const { phase, onTap } = useHandoff()
  // Translation lookups across the full message tree (mcp-install descriptions/labels
  // live under aiNative.mcpInstall.*, which differs from the namespace above).
  const tMessages = useTranslations()

  if (install.kind === 'deeplink') {
    // A web link (ChatGPT's app listing) opens beside the app; an app scheme
    // (cursor://, vscode:) hands off to the desktop app as before.
    const web = install.url.startsWith('https://')
    return (
      <div className="flex flex-col gap-2 items-start">
        <a
          href={install.url}
          {...(web ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          onClick={(e) => {
            // A web link that led nowhere is answered below (#3034), and taps
            // repeated meanwhile are one attempt. An app scheme leaves the page
            // in front by design, so it is not watched.
            if (!web || onTap(e)) onAttempt?.('deeplink')
          }}
          className={raisedButtonClass('primary', 'md', 'self-start')}
        >
          <ExternalLink className="w-3.5 h-3.5" />
          {web && phase === 'opening' ? t('opening', { app: appName }) : tMessages(install.labelKey)}
        </a>
        {web && phase === 'stalled' && <HandoffFallback url={install.url} app={appName} />}
      </div>
    )
  }

  if (install.kind === 'deeplink-copy') {
    return <DeeplinkCopyAction install={install} appName={appName} onAttempt={onAttempt} second={second} />
  }

  if (install.kind === 'command') {
    return (
      <CommandBox
        command={install.command}
        label={tMessages(install.descriptionKey)}
        copyLabel={t('copy')}
        onCopied={() => onAttempt?.('command')}
      />
    )
  }

  if (install.kind === 'paste-url') {
    return (
      <CopyField
        label={tMessages(install.descriptionKey)}
        value={install.url}
        copyLabel={t('copyUrl')}
        onCopied={() => onAttempt?.('paste-url')}
      />
    )
  }

  if (install.kind === 'paste-config') {
    return (
      <div className="flex flex-col gap-1.5 w-full">
        <FieldLabel>{tMessages(install.descriptionKey)}</FieldLabel>
        <div className="rounded-[4px] border-[1.5px] border-rule-strong bg-ink relative">
          <pre className="px-4 py-3 font-mono text-[12px] leading-[1.5] text-paper overflow-x-auto">
            <code>{install.config}</code>
          </pre>
          <div className="absolute top-2 right-2">
            <CopyButton
              value={install.config}
              label={t('copy')}
              onCopied={() => onAttempt?.('paste-config')}
            />
          </div>
        </div>
      </div>
    )
  }

  return null
}

/** A text selection made inside `el`, which a click ending a drag leaves. */
function selectsTextIn(el: HTMLElement): boolean {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.toString()) return false
  return selection.anchorNode != null && el.contains(selection.anchorNode)
}

/** A shell command in a dark box. A tap anywhere on the box copies it, as the
 *  corner icon does; a drag that selects part of it is left as a selection. */
function CommandBox({
  command,
  label,
  copyLabel,
  onCopied,
}: {
  command: string
  label: string
  copyLabel: string
  onCopied?: () => void
}) {
  const state = useCopy(command, onCopied)
  return (
    <div className="flex flex-col gap-1.5 w-full">
      <FieldLabel>{label}</FieldLabel>
      <div className="rounded-[4px] border-[1.5px] border-rule-strong bg-ink relative">
        <pre
          data-copy-command
          title={copyLabel}
          onClick={(e) => {
            if (selectsTextIn(e.currentTarget)) return
            void state.copy()
          }}
          className="px-4 py-3 pr-14 font-mono text-[12.5px] text-paper overflow-x-auto whitespace-pre cursor-pointer"
        >
          <code>$ {command}</code>
        </pre>
        <div className="absolute top-2 right-2">
          <CopyButton value={command} label={copyLabel} iconOnly state={state} />
        </div>
      </div>
    </div>
  )
}

function DeeplinkCopyAction({
  install,
  appName,
  onAttempt,
  second,
}: {
  install: Extract<InstallMethod, { kind: 'deeplink-copy' }>
  appName: string
  onAttempt?: OnInstallAttempt
  second: boolean
}) {
  const t = useTranslations('aiNative.installInstructions')
  const tMessages = useTranslations()
  const [copied, setCopied] = useState(false)
  const { phase, onTap } = useHandoff()

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Fires before the clipboard promise settles: the deeplink opens either
    // way, so the handoff has happened whether or not the copy succeeded.
    // Taps repeated while nothing opens are one attempt (#3034).
    if (onTap(e)) onAttempt?.('deeplink-copy')
    navigator.clipboard
      ?.writeText(install.clipboardValue)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2400)
      })
      // error-reporting: log-only — clipboard is permission-gated; the fallback
      // chips below let the user copy manually
      .catch(() => {
        /* user can copy via the fallback chips below */
      })
  }

  return (
    <div className="flex flex-col gap-3">
      <a
        href={install.deeplinkUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        className={raisedButtonClass(second ? 'neutral' : 'primary', second ? 'sm' : 'md', 'self-start')}
      >
        <ExternalLink className="w-3.5 h-3.5" />
        {phase === 'opening' ? t('opening', { app: appName }) : second ? t('formButton') : tMessages(install.labelKey)}
      </a>
      {phase === 'stalled' && <HandoffFallback url={install.deeplinkUrl} app={appName} />}
      {copied && (
        <span className="inline-flex items-center gap-1.5 font-sans text-[12px] text-[#16A34A]">
          <Check className="w-3.5 h-3.5" />
          {t('urlCopied')}
        </span>
      )}
      {install.fields.map((field) => (
        <CopyField
          key={field.labelKey}
          label={tMessages(field.labelKey)}
          value={field.value}
          copyLabel={t('copy')}
        />
      ))}
    </div>
  )
}

/**
 * The recorded setup, inline. The link to the hub page asked people to leave
 * the modal to find out how. The narration is English, so a non-English UI
 * turns its subtitles on.
 */
function WalkthroughPlayer({
  media,
  title,
  clientId,
}: {
  media: WalkthroughMedia
  title: string
  clientId: string
}) {
  const locale = useLocale()
  const [played, setPlayed] = useState(false)
  return (
    <figure className="flex flex-col gap-2.5">
      <video
        controls
        playsInline
        preload="none"
        poster={media.poster}
        aria-label={title}
        onPlay={() => {
          if (played) return
          setPlayed(true)
          activation.aiWalkthroughPlayed(clientId)
        }}
        className="w-full rounded-[4px] bg-band border-[1.5px] border-rule-strong"
        style={{ aspectRatio: media.aspect ?? 16 / 9 }}
      >
        <source src={walkthroughVideoSrc(media.file)} type="video/mp4" />
        {Object.entries(media.captions).map(([lang, src]) => (
          <track
            key={lang}
            kind="subtitles"
            src={src}
            srcLang={lang}
            label={lang === 'es' ? 'Español' : 'English'}
            default={lang === locale && locale !== 'en'}
          />
        ))}
      </video>
      <figcaption className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-warm">
        <PlayCircle className="w-3 h-3 text-flame" />
        {title} · {Math.round(media.duration)}s
      </figcaption>
    </figure>
  )
}

/** Numbered steps, with the install action under the one it belongs to. */
function Steps({
  stepKeys,
  attachAfter,
  action,
}: {
  stepKeys: string[]
  attachAfter: number
  action: React.ReactNode
}) {
  const tMessages = useTranslations()
  return (
    <ol className="flex flex-col gap-[18px]">
      {stepKeys.map((stepKey, i) => (
        <li key={stepKey} className="flex gap-3.5">
          <span className="w-6 shrink-0 font-mono text-[13px] font-bold leading-5 text-flame">
            {(i + 1).toString().padStart(2, '0')}
          </span>
          {/* min-w-0 so a long unbroken URL inside the action scrolls in its
              own field instead of widening the step and the modal with it. */}
          <div className="flex flex-col gap-[13px] flex-1 min-w-0">
            <span className="font-sans text-[14.5px] leading-[22px] text-ink">
              {tMessages(stepKey)}
            </span>
            {attachAfter === i + 1 && action}
          </div>
        </li>
      ))}
    </ol>
  )
}

/**
 * How to connect *client*, in the signed-in app. A client with an official
 * listing to lead with (`appListing`: Claude's plugin page) shows that button
 * and its steps, and keeps its own install, the connector form with its
 * fields to copy, folded below as the second option.
 */
export function InstallInstructions({
  client,
  onAttempt,
}: {
  client: McpClientMeta
  onAttempt?: OnInstallAttempt
}) {
  const t = useTranslations('aiNative.installInstructions')
  const [formOpen, setFormOpen] = useState(false)
  const formId = useId()
  const { appListing } = client

  if (!appListing) return <ClientInstall client={client} onAttempt={onAttempt} />

  return (
    <div className="flex flex-col gap-[18px]">
      <Steps
        stepKeys={appListing.stepKeys}
        attachAfter={1}
        action={
          <InstallAction
            install={{ kind: 'deeplink', url: appListing.url, labelKey: appListing.labelKey }}
            appName={client.name}
            onAttempt={onAttempt}
          />
        }
      />
      <div className="flex flex-col gap-[18px] border-t border-rule pt-4">
        {/* A button, not <details>: the onboarding flow takes Enter as
            Continue everywhere but on buttons and links. */}
        <button
          type="button"
          aria-expanded={formOpen}
          aria-controls={formId}
          onClick={() => setFormOpen((open) => !open)}
          className="inline-flex items-center gap-1.5 self-start text-left font-sans text-[13px] font-semibold text-ink-soft underline-offset-2 hover:text-ink hover:underline"
        >
          <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${formOpen ? '' : '-rotate-90'}`} aria-hidden />
          {t('formToggle')}
        </button>
        <div id={formId} hidden={!formOpen}>
          {formOpen && <ClientInstall client={client} onAttempt={onAttempt} second />}
        </div>
      </div>
    </div>
  )
}

/** The client's own install (`install`): its video, requirement, steps and action. */
function ClientInstall({
  client,
  onAttempt,
  second = false,
}: {
  client: McpClientMeta
  onAttempt?: OnInstallAttempt
  /** Shown under another main button, so its own is the quieter one. */
  second?: boolean
}) {
  const t = useTranslations('aiNative.installInstructions')
  const tMessages = useTranslations()
  const { install, prerequisite, stepKeys, walkthrough } = client

  return (
    <div className="flex flex-col gap-[18px]">
      {walkthrough?.media && (
        <WalkthroughPlayer media={walkthrough.media} title={t('walkthroughTitle')} clientId={client.id} />
      )}

      {prerequisite && (
        <div className="flex gap-[11px] pl-3.5 pr-[15px] pt-3.5 pb-[15px] rounded-[3px] bg-flame-tint border-l-2 border-flame">
          <AlertTriangle className="w-[15px] h-[15px] text-flame shrink-0 mt-0.5" />
          <div className="flex flex-col gap-[5px] min-w-0">
            <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.11em] text-flame">
              {t('requirementTag')}
            </span>
            <span className="font-sans text-[14px] font-semibold text-ink leading-[19px]">
              {tMessages(prerequisite.labelKey)}
            </span>
            <span className="font-sans text-[13px] text-ink-soft leading-5">
              {tMessages(prerequisite.detailKey)}
              {prerequisite.learnMoreUrl && (
                <>
                  {' '}
                  <a
                    href={prerequisite.learnMoreUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-semibold text-flame underline-offset-2 hover:underline"
                  >
                    {t('learnMore')}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
            </span>
          </div>
        </div>
      )}

      <Steps
        stepKeys={stepKeys}
        attachAfter={client.attachInstallAfterStep ?? 1}
        action={<InstallAction install={install} appName={client.name} onAttempt={onAttempt} second={second} />}
      />

      {walkthrough && !walkthrough.media && (
        <Link
          href={walkthrough.href as never}
          target="_blank"
          className="inline-flex items-center gap-1.5 self-start font-sans text-[13px] font-semibold text-flame underline-offset-2 hover:underline"
        >
          <PlayCircle className="w-3.5 h-3.5" />
          {tMessages(walkthrough.labelKey)}
        </Link>
      )}
    </div>
  )
}
