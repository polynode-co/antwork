'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowUpRight, Bot, Plus } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { InstallPanel, type ConnectedClient } from '@/components/onboarding/install-panel'
import { CopyMcpUrl } from '@/components/landing/v5/copy-mcp-url'
import { MCP_CLIENTS, resolveMcpClient } from '@/lib/mcp-install'
import { cn } from '@/lib/utils'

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
    <Image src={src} alt="" width={20} height={20} className={cn('h-5 w-5 shrink-0 object-contain', invert && 'brightness-0')} unoptimized />
  ) : (
    // A client we have no logo for (a custom MCP host): its name, never another's mark.
    <Bot className="h-5 w-5 shrink-0 text-ink-muted" strokeWidth={1.75} />
  )
}

/**
 * Section 01 of Connections (antwork.pen "CONNECTIONS page"): the AI clients
 * that can post to this account, the common ones not yet connected, and the
 * line that any MCP client works with the same address.
 *
 * Connecting is the existing `InstallPanel` — its steps, deep links and
 * "listening" state — opened under the table on the client you picked. With
 * nothing connected it is open from the start: this is where a new account
 * lands after signup, and the first thing to do is here.
 */
export function AiClientsTable({
  clients,
  hideFirstPrompt,
  optedOut,
  footer,
}: {
  /** The shared poll's answer; null while the first read is in flight. */
  clients: ConnectedClient[] | null
  hideFirstPrompt: boolean
  /** "I won't use an AI": the panel holds that answer and its undo, so it stays open. */
  optedOut: boolean
  footer?: React.ReactNode
}) {
  const t = useTranslations('connections.aiSection')
  const ago = useAgo()
  const rows = useMemo(() => aiClientRows(clients ?? []), [clients])
  const connectedIds = new Set(rows.map((r) => r.key))
  const offered = COMMON_CLIENTS.map((id) => MCP_CLIENTS.find((c) => c.id === id)).filter(
    (c): c is (typeof MCP_CLIENTS)[number] => Boolean(c) && !connectedIds.has(c!.id),
  )
  // Which client's setup is open under the table. `''` is the panel with no
  // client picked, open by default until something is connected.
  const [open, setOpen] = useState<string | null>(null)
  const panel = open ?? ((clients !== null || optedOut) && rows.length === 0 ? '' : null)

  return (
    <div className="flex flex-col gap-4">
      <div className="border border-rule bg-white">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center gap-3.5 border-b border-rule px-4 py-3.5 sm:px-5">
            <ClientLogo src={r.logo} invert={r.invert} />
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink sm:flex-none sm:w-[150px]">{r.name}</span>
            <span className="flex w-[130px] shrink-0 items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden />
              <span className="font-mono text-[11px] text-[#1F7A3D]">{t('connected')}</span>
            </span>
            {r.lastActiveAt && (
              <span className="hidden font-mono text-[11px] text-ink-muted sm:inline">{t('lastUsed', { ago: ago(r.lastActiveAt) ?? '' })}</span>
            )}
          </div>
        ))}

        {offered.map((c) => (
          <div key={c.id} className="flex items-center gap-3.5 border-b border-rule bg-[#FBFAF6] px-4 py-3.5 sm:px-5">
            <ClientLogo src={c.logo} invert={c.invert} />
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink-soft sm:flex-none sm:w-[150px]">{c.name}</span>
            <span className="hidden w-[130px] shrink-0 items-center gap-1.5 sm:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#D8D3C9]" aria-hidden />
              <span className="font-mono text-[11px] text-ink-muted">{t('notConnected')}</span>
            </span>
            <span className="hidden flex-1 font-mono text-[11px] text-ink-muted md:inline">{t(`hints.${c.id}`)}</span>
            <button
              type="button"
              onClick={() => setOpen(panel === c.id ? null : c.id)}
              aria-expanded={panel === c.id}
              className="ml-auto shrink-0 bg-ink px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-[#2A2926]"
            >
              {panel === c.id ? t('hide') : t('connect')}
            </button>
          </div>
        ))}

        <div className="flex flex-col gap-3 bg-[#FFF4EC] px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
          <span className="flex min-w-0 items-center gap-3.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center border border-flame">
              <Plus className="h-3 w-3 text-flame" strokeWidth={2.5} aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[14px] font-semibold text-ink">{t('anyTitle')}</span>
              <span className="font-mono text-[11px] text-ink-muted">{t('anyBody')}</span>
            </span>
          </span>
          <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <CopyMcpUrl label={t('copy')} copiedLabel={t('copied')} />
            <Link
              href={'/docs/mcp' as never}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 border border-rule bg-white px-3 py-[13px] text-[12.5px] font-semibold text-ink hover:border-ink"
            >
              {t('guide')}
              <ArrowUpRight className="h-3 w-3" aria-hidden />
            </Link>
          </span>
        </div>
      </div>

      {panel !== null && (
        <div className="border border-rule bg-white p-4 sm:p-5">
          <InstallPanel
            key={panel || 'any'}
            mode="authenticated"
            preselectedClientId={panel || null}
            hideHeader
            hideIdleStatus
            hideFirstPrompt={hideFirstPrompt}
          />
        </div>
      )}
      {footer}
    </div>
  )
}
