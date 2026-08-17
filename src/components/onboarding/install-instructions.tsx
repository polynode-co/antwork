'use client'

import React, { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Copy, Check, ExternalLink, AlertTriangle } from 'lucide-react'
import type { McpClientMeta, InstallMethod } from '@/lib/mcp-install'

/** Called when the user takes the action that hands them to the AI client.
 *  The install methods differ in what "taking it" means — opening a deeplink,
 *  copying a URL, copying a CLI command — but all of them are the same funnel
 *  step: the last thing we can observe before the third party takes over. */
export type OnInstallAttempt = (method: InstallMethod['kind']) => void

function CopyButton({
  value,
  label,
  iconOnly = false,
  onCopied,
}: {
  value: string
  label: string
  iconOnly?: boolean
  onCopied?: () => void
}) {
  const t = useTranslations('aiNative.installInstructions')
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          onCopied?.()
          setTimeout(() => setCopied(false), 1800)
        } catch {
          // error-reporting: log-only — clipboard access is permission-gated;
          // the command stays on screen for the user to select manually.
        }
      }}
      aria-label={copied ? t('copied') : label}
      title={copied ? t('copied') : label}
      className={
        iconOnly
          ? 'inline-flex items-center justify-center w-8 h-8 border border-[#3A3A3A] hover:border-[#FDFCF9] bg-[#1A1A1A]/80 hover:bg-[#1A1A1A] text-[#FDFCF9] transition-colors'
          : 'inline-flex items-center gap-2 px-3 py-2 border border-[#E5E2DC] hover:border-[#1A1A1A] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[12px] font-semibold transition-colors'
      }
    >
      {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
      {!iconOnly && (copied ? t('copied') : label)}
    </button>
  )
}

function InstallAction({
  install,
  onAttempt,
}: {
  install: InstallMethod
  onAttempt?: OnInstallAttempt
}) {
  const t = useTranslations('aiNative.installInstructions')
  // Translation lookups across the full message tree (mcp-install descriptions/labels
  // live under aiNative.mcpInstall.*, which differs from the namespace above).
  const tMessages = useTranslations()

  if (install.kind === 'deeplink') {
    return (
      <a
        href={install.url}
        onClick={() => onAttempt?.('deeplink')}
        className="inline-flex items-center justify-center gap-2.5 px-5 py-3.5 bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors self-start"
      >
        <ExternalLink className="w-4 h-4" />
        {tMessages(install.labelKey)}
      </a>
    )
  }

  if (install.kind === 'deeplink-copy') {
    return <DeeplinkCopyAction install={install} onAttempt={onAttempt} />
  }

  if (install.kind === 'command') {
    return (
      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777]">
          {tMessages(install.descriptionKey).toUpperCase()}
        </span>
        <div className="border border-[#E5E2DC] bg-[#1A1A1A] relative">
          <pre className="px-4 py-3 pr-14 font-mono text-[12.5px] text-[#FDFCF9] overflow-x-auto whitespace-pre">
            <code>$ {install.command}</code>
          </pre>
          <div className="absolute top-2 right-2">
            <CopyButton
              value={install.command}
              label={t('copy')}
              iconOnly
              onCopied={() => onAttempt?.('command')}
            />
          </div>
        </div>
      </div>
    )
  }

  if (install.kind === 'paste-url') {
    return (
      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777]">
          {tMessages(install.descriptionKey).toUpperCase()}
        </span>
        <div className="flex items-stretch gap-0 border border-[#E5E2DC] bg-[#FAF7F1]">
          <code className="flex-1 px-4 py-3 font-mono text-[13px] text-[#1A1A1A] overflow-x-auto">
            {install.url}
          </code>
          <div className="border-l border-[#E5E2DC] flex items-center px-2 bg-[#FDFCF9]">
            <CopyButton
              value={install.url}
              label={t('copyUrl')}
              onCopied={() => onAttempt?.('paste-url')}
            />
          </div>
        </div>
      </div>
    )
  }

  if (install.kind === 'paste-config') {
    return (
      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777]">
          {tMessages(install.descriptionKey).toUpperCase()}
        </span>
        <div className="border border-[#E5E2DC] bg-[#1A1A1A] relative">
          <pre className="px-4 py-3 font-mono text-[12px] leading-[1.5] text-[#FDFCF9] overflow-x-auto">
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

function DeeplinkCopyAction({
  install,
  onAttempt,
}: {
  install: Extract<InstallMethod, { kind: 'deeplink-copy' }>
  onAttempt?: OnInstallAttempt
}) {
  const t = useTranslations('aiNative.installInstructions')
  const tMessages = useTranslations()
  const [copied, setCopied] = useState(false)

  const handleClick = () => {
    // Fires before the clipboard promise settles: the deeplink opens either
    // way, so the handoff has happened whether or not the copy succeeded.
    onAttempt?.('deeplink-copy')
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
        className="inline-flex items-center justify-center gap-2.5 px-5 py-3.5 bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors self-start"
      >
        <ExternalLink className="w-4 h-4" />
        {tMessages(install.labelKey)}
      </a>
      {copied && (
        <span className="inline-flex items-center gap-1.5 font-sans text-[12px] text-[#16A34A]">
          <Check className="w-3.5 h-3.5" />
          {t('urlCopied')}
        </span>
      )}
      {install.fields.map((field) => (
        <div key={field.labelKey} className="flex flex-col gap-2">
          <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-[#777777]">
            {tMessages(field.labelKey).toUpperCase()}
          </span>
          <div className="flex items-stretch gap-0 border border-[#E5E2DC] bg-[#FAF7F1]">
            <code className="flex-1 px-4 py-3 font-mono text-[13px] text-[#1A1A1A] overflow-x-auto">
              {field.value}
            </code>
            <div className="border-l border-[#E5E2DC] flex items-center px-2 bg-[#FDFCF9]">
              <CopyButton value={field.value} label={t('copy')} />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function InstallInstructions({
  client,
  onAttempt,
}: {
  client: McpClientMeta
  onAttempt?: OnInstallAttempt
}) {
  const t = useTranslations('aiNative.installInstructions')
  const tMessages = useTranslations()
  const { install, prerequisite, stepKeys } = client
  const attachAfter = client.attachInstallAfterStep ?? 1

  return (
    <div className="flex flex-col gap-5">
      {prerequisite && (
        <div className="flex gap-3 px-4 py-3 bg-[#FFF6E5] border border-[#F5D38B]">
          <AlertTriangle className="w-4 h-4 text-[#B8730A] shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-sans text-[13px] font-semibold text-[#1A1A1A] leading-snug">
              {tMessages(prerequisite.labelKey)}
            </span>
            <span className="font-sans text-[12.5px] text-[#5C4A1F] leading-[1.5]">
              {tMessages(prerequisite.detailKey)}
              {prerequisite.learnMoreUrl && (
                <>
                  {' '}
                  <a
                    href={prerequisite.learnMoreUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-semibold text-[#B8730A] underline-offset-2 hover:underline"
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

      <ol className="flex flex-col gap-4">
        {stepKeys.map((stepKey, i) => (
          <li key={i} className="flex flex-col gap-3">
            <div className="flex gap-3">
              <span className="font-semibold text-[#FF6D1F] text-[16px] leading-none mt-0.5">
                {(i + 1).toString().padStart(2, '0')}
              </span>
              <span className="font-sans text-[14px] leading-[1.6] text-[#1A1A1A]">
                {tMessages(stepKey)}
              </span>
            </div>
            {attachAfter === i + 1 && (
              <div className="ml-7">
                <InstallAction install={install} onAttempt={onAttempt} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
