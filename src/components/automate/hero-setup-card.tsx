'use client'

import React from 'react'
import { ArrowRight, Info } from 'lucide-react'
import { CopyButton } from '@/components/docs/copy-button'
import { SetupStepRow } from '@/components/automate/claude-leaf-setup'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { ANTWORK_MCP_URL } from '@/lib/mcp-install'

export interface HeroSetupCardLabels {
  head: string
  copy: string
  copied: string
  installButton: string
  openButton: string
  openNote: string
}

/**
 * The setup card in the hero of every /automate/<client> page that is not
 * Claude's or ChatGPT's (those have `HeroConnect`) or a workflow tool's
 * (antwork.pen, "Automate hero v3 · chat app / coding tool / IDE"): the page's
 * job is to connect that client, so its steps sit beside the headline instead
 * of a drawn screenshot.
 *
 * The client's own setup steps (`CLIENT_ANGLE`), with its one install action in
 * step 1: the command to copy, the config to paste, or the one-click install
 * link. The step that names the server URL carries it with Copy. Every copy
 * and every install click sends `ai_connect_attempted`, as `ConnectCta` does
 * on the Claude and ChatGPT pages, so every hub's hero can be compared.
 */
export function HeroSetupCard({
  client,
  surface,
  install,
  steps,
  notes,
  labels,
}: {
  client: string
  surface: string
  /** `openUrl`: a chat app's connectors page, opened with the server URL copied (`deeplink-copy`). */
  install: { kind: 'command' | 'paste' | 'deeplink'; value: string; deeplinkUrl?: string; openUrl?: string }
  steps: { title: string; body: string; copyUrl?: boolean }[]
  /** Under the steps: what the client needs (plan, account), and a sibling page. */
  notes: React.ReactNode[]
  labels: HeroSetupCardLabels
}) {
  const attempted = (method: string) => trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method, surface })

  const urlStep = steps.some((s) => s.copyUrl)
  const open = async () => {
    try {
      await navigator.clipboard.writeText(ANTWORK_MCP_URL)
    } catch {
      // error-reporting: log-only — a blocked clipboard is the browser's call;
      // the URL is in the card to copy by hand.
    }
    attempted('deeplink-copy')
  }

  const installAction =
    install.openUrl ? (
      <div className="flex flex-col gap-1.5">
        <a
          href={install.openUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={open}
          className={raisedButtonClass('primary', 'sm', 'self-start')}
        >
          {labels.openButton}
          <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
        </a>
        <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{labels.openNote}</span>
      </div>
    ) : install.kind === 'deeplink' && install.deeplinkUrl ? (
      <div className="flex flex-col gap-1.5">
        <a href={install.deeplinkUrl} onClick={() => attempted('deeplink')} className={raisedButtonClass('primary', 'sm', 'self-start')}>
          {labels.installButton}
          <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
        </a>
      </div>
    ) : install.kind === 'command' || (install.kind === 'paste' && !(urlStep && install.value === ANTWORK_MCP_URL)) ? (
      <div
        className="flex items-start gap-2.5 rounded-[6px] bg-[#16151A] py-2.5 pl-3.5 pr-2"
        onClickCapture={(e) => {
          if ((e.target as HTMLElement).closest('button')) attempted(install.kind === 'command' ? 'copy-command' : 'copy-config')
        }}
      >
        <pre className="flex-1 min-w-0 whitespace-pre-wrap break-all font-mono text-[12px] leading-[19px] text-[#F2F0F5]">
          {install.kind === 'command' ? <span className="text-flame">$ </span> : null}
          {install.value}
        </pre>
        <CopyButton
          value={install.value}
          label={labels.copy}
          copiedLabel={labels.copied}
          className="shrink-0 rounded-[4px] bg-flame px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-[#FF8A4C]"
        />
      </div>
    ) : null

  return (
    <div id="connect" className="scroll-mt-24 flex flex-col bg-paper border-[1.5px] border-ink rounded-[8px] shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-band border-b border-[#D8D3C9]">
        <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-ink">{labels.head}</span>
      </div>
      <ol className="flex flex-col">
        {steps.map((step, i) => (
          <SetupStepRow key={step.title} n={i + 1} title={step.title} note={step.body}>
            {i === 0 ? installAction : null}
            {step.copyUrl ? (
              <span
                className="flex items-center gap-2 pl-3 pr-2 py-1.5 bg-band border border-rule rounded-[4px]"
                onClickCapture={(e) => {
                  if ((e.target as HTMLElement).closest('button')) attempted('copy-url')
                }}
              >
                <span className="flex-1 min-w-0 break-all font-mono text-[12.5px] text-ink">{ANTWORK_MCP_URL}</span>
                <CopyButton value={ANTWORK_MCP_URL} label={labels.copy} copiedLabel={labels.copied} iconOnly className="p-1 text-ink-soft hover:text-ink" />
              </span>
            ) : null}
          </SetupStepRow>
        ))}
      </ol>
      {notes.length > 0 && (
        <div className="flex flex-col gap-1.5 px-4 py-3 border-t border-rule bg-band">
          {notes.map((note, i) => (
            <p key={i} className="flex items-start gap-2 font-sans text-[12.5px] leading-[18px] text-ink-soft">
              <Info aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-[2px] text-ink-muted" strokeWidth={2} />
              <span>{note}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
