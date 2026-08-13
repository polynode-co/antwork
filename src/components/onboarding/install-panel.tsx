'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { ArrowRight, ArrowDown, ChevronRight, CheckCircle2, Loader2, X } from 'lucide-react'
import { MCP_CLIENTS, matchMcpClient, McpClientMeta, McpClientId, ANTWORK_MCP_URL } from '@/lib/mcp-install'
import { InstallInstructions } from './install-instructions'
import { RaisedButton } from '@/components/ui/raised-button'

export interface ConnectedClient {
  clientId: string
  clientName: string
  lastActiveAt: string | null
}

export type InstallPanelMode = 'public' | 'authenticated'

export interface InstallPanelProps {
  /** `authenticated` polls the user's MCP clients and celebrates on connect.
   *  `public` is used on the unauthenticated landing — static status message, no polling. */
  mode: InstallPanelMode
  preselectedClientId?: string | null
  /** Called when the user hits "Continue" after a connection is detected. Only
   *  reachable in `authenticated` mode. */
  onContinue?: () => void
  /** Override the responsive grid layout for the client cards. Lets the parent
   *  squeeze the panel into a narrower column without us hardcoding breakpoints. */
  gridClassName?: string
  /** Hide the built-in "PICK YOURS TO INSTALL ↓" header (parent provides one). */
  hideHeader?: boolean
}

export function InstallPanel({
  mode,
  preselectedClientId,
  onContinue,
  gridClassName = 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
  hideHeader = false,
}: InstallPanelProps) {
  const t = useTranslations('aiNative.installPanel')
  const [selectedId, setSelectedId] = useState<string | null>(
    preselectedClientId && MCP_CLIENTS.some((c) => c.id === preselectedClientId)
      ? preselectedClientId
      : null
  )

  const connected = useConnectedClientsPolling(mode)

  // "Fresh" = connected *after* this component mounted. Prevents false
  // celebrations on revisit.
  const initialIds = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (connected && initialIds.current === null) {
      initialIds.current = new Set(connected.map((c) => c.clientId))
    }
  }, [connected])

  const fresh = useMemo(() => {
    if (!connected || !initialIds.current) return []
    return connected.filter((c) => !initialIds.current!.has(c.clientId))
  }, [connected])

  const selectedClient: McpClientMeta | undefined = MCP_CLIENTS.find(
    (c) => c.id === selectedId
  )

  // Connected clients rise to the top so the user immediately sees their
  // state. Stable within each group (preserves MCP_CLIENTS order otherwise).
  const sortedClients = useMemo(() => {
    if (!connected || connected.length === 0) return MCP_CLIENTS
    const connectedIds = new Set(
      connected
        .map((c) => matchMcpClient(c.clientName)?.id)
        .filter((id): id is McpClientId => Boolean(id))
    )
    return [...MCP_CLIENTS].sort((a, b) => {
      const aConn = connectedIds.has(a.id) ? 0 : 1
      const bConn = connectedIds.has(b.id) ? 0 : 1
      return aConn - bConn
    })
  }, [connected])

  return (
    <div className="flex flex-col gap-6 w-full max-w-[1100px] mx-auto">
      {/* Live status only in authenticated mode — public landing skips the pill
          since the hero subhead already says "No signup needed." */}
      {mode === 'authenticated' && (
        <ConnectionStatus fresh={fresh} onContinue={onContinue} />
      )}

      {/* Instruction label */}
      {!hideHeader && (
        <div className="flex items-center gap-2.5 self-center">
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
            {t('header')}
          </span>
          <ArrowDown className="w-3.5 h-3.5 text-[#FF6D1F] animate-bounce" strokeWidth={2.5} />
        </div>
      )}

      {/* Client grid */}
      <div className={`grid gap-3 ${gridClassName}`}>
        {sortedClients.map((client) => {
          const matched = connected?.find(
            (c) => matchMcpClient(c.clientName)?.id === client.id
          )
          return (
            <RaisedButton
              key={client.id}
              onClick={() => setSelectedId(client.id)}
              className="group gap-3 px-5 py-4 text-left"
            >
              <span className="relative w-7 h-7 flex items-center justify-center shrink-0">
                <Image
                  src={client.logo}
                  alt={client.name}
                  width={28}
                  height={28}
                  className={`object-contain ${client.invert ? 'brightness-0' : ''}`}
                  unoptimized
                />
              </span>
              <span className="flex flex-col flex-1 min-w-0">
                <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] leading-tight">
                  {client.name}
                </span>
                {matched && (
                  <span className="inline-flex items-center gap-1 mt-0.5 font-sans text-[11px] text-[#16A34A]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                    {t('connected')}
                  </span>
                )}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0 text-[#1A1A1A] group-hover:text-[#FF6D1F] group-hover:translate-x-0.5 transition-all" />
            </RaisedButton>
          )
        })}
      </div>

      {/* Selected install — modal so the side-by-side hero layout doesn't shift. */}
      {selectedClient && (
        <InstallModal
          client={selectedClient}
          onClose={() => setSelectedId(null)}
        />
      )}

      {/* Footer hint — authenticated only. On the public landing the hero
          subhead already conveys the "any MCP client" message. */}
      {mode === 'authenticated' && (
        <p className="font-sans text-[12px] text-[#777777] max-w-[720px]">
          {t.rich('footerHelp', {
            url: () => (
              <code className="font-mono text-[11.5px] px-1.5 py-0.5 bg-[#FAF7F1] border border-[#E5E2DC]">
                {ANTWORK_MCP_URL}
              </code>
            ),
          })}
        </p>
      )}
    </div>
  )
}

/* -------------------------------- polling --------------------------------- */

export function useConnectedClientsPolling(mode: InstallPanelMode) {
  const { user } = useAuth()
  const [clients, setClients] = useState<ConnectedClient[] | null>(null)

  useEffect(() => {
    if (mode !== 'authenticated' || !user) return
    let stopped = false

    const poll = async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch('/api/user/mcp-clients', {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const data = await res.json()
        if (stopped) return
        setClients(data.clients || [])
      } catch {
        // error-reporting: log-only — a recoverable step; the UI falls back to
        // the path below
        /* transient error — next tick will retry */
      }
    }

    poll()
    const id = setInterval(poll, 3000)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [mode, user])

  return clients
}

/* --------------------------------- modal ---------------------------------- */

export function InstallModal({
  client,
  onClose,
}: {
  client: McpClientMeta
  onClose: () => void
}) {
  const t = useTranslations('aiNative.installPanel')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 py-8 bg-[#1A1A1A]/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('modalAriaLabel', { name: client.name })}
    >
      <div
        className="relative w-full max-w-[560px] max-h-[calc(100svh-4rem)] overflow-y-auto bg-[#FDFCF9] border border-[#E5E2DC] shadow-[0_20px_60px_-20px_rgba(20,15,10,0.4)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 inline-flex items-center justify-center w-8 h-8 text-[#777777] hover:text-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
        <div className="p-6 md:p-8">
          <div className="flex items-center gap-3 mb-6 pr-10">
            <Image
              src={client.logo}
              alt={client.name}
              width={28}
              height={28}
              className={`object-contain ${client.invert ? 'brightness-0' : ''}`}
              unoptimized
            />
            <h3 className="font-semibold text-[22px] md:text-[24px] text-[#1A1A1A]">
              {t('modalTitle', { name: client.name })}
            </h3>
          </div>
          <InstallInstructions client={client} />
        </div>
      </div>
    </div>
  )
}

/* ----------------------------- status variants ---------------------------- */

function ConnectionStatus({
  fresh,
  onContinue,
}: {
  fresh: ConnectedClient[]
  onContinue?: () => void
}) {
  const t = useTranslations('aiNative.installPanel')

  if (fresh.length === 0) {
    return (
      <div className="inline-flex items-center gap-3 px-5 py-3 bg-[#FAF7F1] border border-[#E5E2DC] self-start">
        <Loader2 className="w-4 h-4 text-[#FF6D1F] animate-spin" />
        <span className="font-sans text-[13px] font-medium text-[#1A1A1A]">
          {t('listening')}
        </span>
      </div>
    )
  }

  const first = fresh[0]
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 bg-[#F1F8F4] border border-[#BBE3C9]">
      <div className="flex items-center gap-3">
        <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
        <div className="flex flex-col">
          <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
            {t('connectedFrom', { name: first.clientName })}
          </span>
          <span className="font-sans text-[12px] text-[#555555]">
            {fresh.length > 1
              ? t('moreReady', { count: fresh.length - 1 })
              : t('next')}
          </span>
        </div>
      </div>
      {onContinue && (
        <button
          type="button"
          onClick={onContinue}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F] hover:text-[#1A1A1A] transition-colors"
        >
          {t('continue')}
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}
