'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowUpRight, Bot, Check, Copy, Plus } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { InstallPanel, type ConnectedClient } from '@/components/onboarding/install-panel'
import { ANTWORK_MCP_URL, MCP_CLIENTS, resolveMcpClient } from '@/lib/mcp-install'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'

/** The common agents, offered as rows until each is connected. */
const COMMON_CLIENTS = ['claude-desktop', 'chatgpt', 'claude-code', 'codex', 'cursor'] as const

export type AiClientRow = { key: string; name: string; logo?: string; invert?: boolean; lastActiveAt: string | null }

/** One row per client, two registrations of the same one (a reinstall) collapsed to the most recent. */
export function aiClientRows(clients: ConnectedClient[]): AiClientRow[] {
  const byKey = new Map<string, AiClientRow>()
  for (const c of clients) {
    const meta = resolveMcpClient(c)
    const key = meta?.id ?? c.clientName
    const prev = byKey.get(key)
    if (prev && (prev.lastActiveAt ?? '') >= (c.lastActiveAt ?? '')) continue
    byKey.set(key, { key, name: meta?.name ?? c.clientName, logo: meta?.logo, invert: meta?.invert, lastActiveAt: c.lastActiveAt })
  }
  return [...byKey.values()].sort((a, b) => (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''))
}

/** "7 min ago" in the viewer's locale. Coarse on purpose: "is it still in use", not an audit log. */
export function useAgo() {
  const locale = useLocale()
  return (iso: string | null) => {
    if (!iso) return null
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })
    if (mins < 60) return rtf.format(-Math.max(mins, 0), 'minute')
    const hours = Math.round(mins / 60)
    if (hours < 24) return rtf.format(-hours, 'hour')
    return rtf.format(-Math.round(hours / 24), 'day')
  }
}

function ClientLogo({ src, invert }: { src?: string; invert?: boolean }) {
  return src ? (
    <Image src={src} alt="" width={18} height={18} className={cn('h-[18px] w-[18px] shrink-0 object-contain', invert && 'brightness-0')} unoptimized />
  ) : (
    // A client we have no logo for (a custom MCP host): its name, never another's mark.
    <Bot className="h-[18px] w-[18px] shrink-0 text-ink-muted" strokeWidth={1.75} />
  )
}

/** Column widths shared by the head and the rows, so they line up. */
const COL = {
  client: 'flex-1 min-w-0 sm:flex-none sm:w-[210px]',
  status: 'hidden sm:flex w-[160px] shrink-0',
  used: 'hidden md:flex w-[140px] shrink-0',
  how: 'hidden md:flex flex-1 min-w-0',
} as const

const HEAD_CELL = 'font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft'

const ROW = 'flex items-center gap-[14px] min-h-[40px] px-4 py-2 border-t border-rule first:border-t-0 sm:first:border-t'

/**
 * A row that opens its client's install modal anywhere it is tapped (#3488).
 * The row's one button stretches over it (`after:inset-0`), so a tap on the
 * logo, the name or the status lands on that button, and the keyboard reaches
 * it as one tab stop, without a button nested in a clickable row.
 */
const OPENABLE_ROW = 'relative cursor-pointer transition-colors hover:bg-band'
const STRETCH = "after:absolute after:inset-0 after:content-['']"

/**
 * "Your AI" on Connections (antwork.pen a9ILvN): the AI clients that can post
 * to this account, the common ones not yet connected with a Connect each, and
 * the row that says any MCP client works with the same address.
 *
 * Connecting is the existing `InstallPanel` in its compact form: Connect opens
 * that client's install modal (steps, deep links, "listening" state). The
 * table is the list, so the panel's own client grid is not drawn again.
 */
export function AiClientsTable({
  clients,
  hideFirstPrompt,
  footer,
}: {
  /** The shared poll's answer; null while the first read is in flight. */
  clients: ConnectedClient[] | null
  hideFirstPrompt: boolean
  footer?: React.ReactNode
}) {
  const t = useTranslations('connections.aiSection')
  const ago = useAgo()
  const rows = useMemo(() => aiClientRows(clients ?? []), [clients])
  const connectedIds = new Set(rows.map((r) => r.key))
  const offered = COMMON_CLIENTS.map((id) => MCP_CLIENTS.find((c) => c.id === id)).filter(
    (c): c is (typeof MCP_CLIENTS)[number] => Boolean(c) && !connectedIds.has(c!.id),
  )
  // The client whose install modal is open, if any.
  const [open, setOpen] = useState<string | null>(null)
  // The panel only carries the install modal now, so it mounts while one is open.
  const showPanel = open !== null

  return (
    <div className="flex flex-col gap-2.5">
      <div className="rounded-[6px] border border-rule bg-white overflow-hidden">
        <div className="hidden sm:flex h-9 items-center gap-[14px] px-4 bg-band">
          <span className={cn(HEAD_CELL, COL.client)}>{t('columns.client')}</span>
          <span className={cn(HEAD_CELL, COL.status)}>{t('columns.status')}</span>
          <span className={cn(HEAD_CELL, COL.used)}>{t('columns.lastUsed')}</span>
          <span className={cn(HEAD_CELL, COL.how)}>{t('columns.how')}</span>
        </div>

        {rows.map((r) => {
          // How it connects: known for the common clients, which are the rows people have.
          const hint = (COMMON_CLIENTS as readonly string[]).includes(r.key)
            ? t(`hints.${r.key as (typeof COMMON_CLIENTS)[number]}`)
            : null
          const used = ago(r.lastActiveAt)
          // A known client reopens its install modal: the walkthrough is how
          // someone reconnects or adds a second workspace, and its footer says
          // the client is connected. A custom host has no modal, so its row
          // stays still and does not look tappable.
          const openable = MCP_CLIENTS.some((c) => c.id === r.key)
          return (
            <div key={r.key} className={cn(ROW, openable && OPENABLE_ROW)}>
              <span className={cn(COL.client, 'flex items-center gap-2.5')}>
                <ClientLogo src={r.logo} invert={r.invert} />
                <span className="flex flex-col min-w-0">
                  {openable ? (
                    <button
                      type="button"
                      onClick={() => setOpen(r.key)}
                      aria-label={t('setupSteps', { name: r.name })}
                      className={cn(
                        STRETCH,
                        'truncate text-left font-sans text-[13.5px] font-medium text-ink rounded-[3px] focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-flame/40',
                      )}
                    >
                      {r.name}
                    </button>
                  ) : (
                    <span className="truncate font-sans text-[13.5px] font-medium text-ink">{r.name}</span>
                  )}
                  <span className="sm:hidden flex items-center gap-1.5 font-sans text-[12px] text-[#1F7A3D]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#2E9E52]" aria-hidden />
                    {[t('connected'), used].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </span>
              <span className={cn(COL.status, 'items-center gap-1.5 font-sans text-[12.5px] text-[#1F7A3D]')}>
                <span className="h-1.5 w-1.5 rounded-full bg-[#2E9E52]" aria-hidden />
                {t('connected')}
              </span>
              <span className={cn(COL.used, 'font-mono text-[11.5px] text-ink-soft tabular-nums')}>{used ?? '—'}</span>
              <span className={cn(COL.how, 'font-sans text-[12.5px] text-ink-soft truncate')}>{hint}</span>
            </div>
          )
        })}

        {offered.map((c) => (
          <div key={c.id} className={cn(ROW, OPENABLE_ROW)}>
            <span className={cn(COL.client, 'flex items-center gap-2.5')}>
              <ClientLogo src={c.logo} invert={c.invert} />
              <span className="flex flex-col min-w-0">
                <span className="truncate font-sans text-[13.5px] font-medium text-ink">{c.name}</span>
                <span className="md:hidden truncate font-sans text-[12px] text-ink-soft">{t(`hints.${c.id}`)}</span>
              </span>
            </span>
            <span className={cn(COL.status, 'items-center gap-1.5 font-sans text-[12.5px] text-ink-muted')}>
              <span className="h-1.5 w-1.5 rounded-full bg-rule-strong" aria-hidden />
              {t('notConnected')}
            </span>
            <span className={cn(COL.used, 'font-mono text-[11.5px] text-ink-muted')}>—</span>
            <span className={cn(COL.how, 'font-sans text-[12.5px] text-ink-soft truncate')}>{t(`hints.${c.id}`)}</span>
            <button type="button" onClick={() => setOpen(c.id)} className={flatButtonClass('neutral', 'xs', cn('ml-auto shrink-0', STRETCH))}>
              {t('connect')}
            </button>
          </div>
        ))}

        {/* Reads like the rows above, so it acts like them (#3624): a tap
            anywhere opens the MCP setup guide through the stretched Guide
            link, and the address with its Copy sits above that overlay. */}
        <div className={cn('flex flex-col gap-3 px-4 py-3 border-t border-rule sm:flex-row sm:items-center', OPENABLE_ROW)}>
          <span className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border border-rule">
              <Plus className="h-3 w-3 text-flame" strokeWidth={2.5} aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-sans text-[13.5px] font-medium text-ink">{t('anyTitle')}</span>
              <span className="font-sans text-[12px] text-ink-soft">{t('anyBody')}</span>
            </span>
          </span>
          <span className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0">
            <McpAddress />
            <Link
              href={'/docs/mcp' as never}
              target="_blank"
              rel="noopener noreferrer"
              className={flatButtonClass('neutral', 'xs', STRETCH)}
            >
              {t('guide')}
              <ArrowUpRight className="h-3 w-3" aria-hidden />
            </Link>
          </span>
        </div>
      </div>

      {showPanel && (
        <InstallPanel
          key={open ?? 'none'}
          mode="authenticated"
          preselectedClientId={open}
          compact
          onInstallClose={() => setOpen(null)}
          hideHeader
          hideIdleStatus
          hideFirstPrompt={hideFirstPrompt}
        />
      )}
      {footer}
    </div>
  )
}

/** The MCP address and a Copy, as one control: what someone wiring up their own agent needs. */
function McpAddress() {
  const t = useTranslations('connections.aiSection')
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ANTWORK_MCP_URL)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // error-reporting: log-only — a blocked clipboard leaves the address on
      // screen to select by hand
    }
  }
  return (
    // `relative z-[1]` lifts it over the row's stretched Guide link, so Copy and selecting the address still work.
    <span className="relative z-[1] inline-flex h-7 items-center rounded-[6px] border border-rule bg-white overflow-hidden">
      <span className="hidden sm:inline px-2.5 font-mono text-[11.5px] text-ink-soft select-all">{ANTWORK_MCP_URL}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? t('copied') : t('copy')}
        className="flex h-full items-center gap-1.5 px-2.5 sm:border-l border-rule font-sans text-[12px] font-medium text-ink hover:bg-band"
      >
        {copied ? <Check className="h-3 w-3 text-ok" aria-hidden /> : <Copy className="h-3 w-3 text-ink-soft" aria-hidden />}
        <span className="sm:hidden">{copied ? t('copied') : t('copy')}</span>
        <span className="hidden sm:inline">{copied ? t('copied') : t('copyShort')}</span>
      </button>
    </span>
  )
}
