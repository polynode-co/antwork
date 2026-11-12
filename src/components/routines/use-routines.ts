'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { reportHandledError } from '@/lib/error-reporting'
import type { PublicRoutine } from '@/lib/routines/routines'
import { aiName } from './routine-sentence'
import { connectedAis, type SuggestedAi } from './routine-suggestions'

/**
 * The Autopilot pages' shared state: the workspace's routines (one read of
 * `GET /api/workspace/[id]/routines`, which returns every routine with its
 * last 20 runs), the AIs on the account, and the actions every page offers
 * (switch on or off, delete, run it now). The list, the detail page and the
 * form page all read the same answer.
 */
export function useRoutines(workspaceId: string) {
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('routines')
  const tr = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const [rows, setRows] = useState<PublicRoutine[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null)
  // The AIs on the user's account. Empty until read, and if the read fails.
  const [ais, setAis] = useState<SuggestedAi[]>([])

  const base = `/api/workspace/${workspaceId}/routines`

  const call = useCallback(
    async (path: string, init: RequestInit = {}) => {
      if (!user) throw new Error('Not signed in')
      const token = await user.getIdToken()
      const res = await fetch(`${base}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      })
      const data = await res
        .json()
        // error-reporting: log-only — a non-JSON answer falls through to the status check below.
        .catch(() => ({}))
      if (!res.ok) {
        if (typeof data?.upgradeUrl === 'string') setUpgradeUrl(data.upgradeUrl)
        throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`)
      }
      return data
    },
    [user, base],
  )

  const load = useCallback(async () => {
    try {
      const data = await call('')
      setRows(data.routines ?? [])
      setLoadError(null)
    } catch (error) {
      // error-reporting: log-only — a non-member is refused here, and the page says so.
      setLoadError(error instanceof Error ? error.message : t('loadFailed'))
      setRows([])
    }
  }, [call, t])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/user/mcp-clients', { headers: { Authorization: `Bearer ${await user.getIdToken()}` } })
        if (!res.ok) return
        const data = (await res.json()) as { clients?: Array<{ clientName: string; surface?: string | null }> }
        if (!cancelled) setAis(connectedAis(data.clients ?? []))
      } catch {
        // error-reporting: log-only — suggestions then read as "connect your AI"; the pages work without them.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user])

  const toggle = async (r: PublicRoutine) => {
    setBusy(r.id)
    setUpgradeUrl(null)
    try {
      await call(`/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status: r.status === 'active' ? 'paused' : 'active' }) })
      await load()
    } catch (error) {
      reportHandledError(error, 'ui.routines.toggle')
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (r: PublicRoutine): Promise<boolean> => {
    setBusy(r.id)
    try {
      await call(`/${r.id}`, { method: 'DELETE' })
      toast.success(t('deleted'))
      await load()
      return true
    } catch (error) {
      reportHandledError(error, 'ui.routines.delete')
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
      return false
    } finally {
      setBusy(null)
    }
  }

  /**
   * "Run it now". A routine Antwork starts is started now; one the user's AI
   * runs on its own schedule cannot be reached from here, so its prompt is
   * copied to paste into that AI. `onNoClipboard` runs when the browser
   * refuses the clipboard (the setup steps have the prompt).
   */
  const runNow = async (r: PublicRoutine, onNoClipboard?: () => void) => {
    const antwork = (r.trigger?.kind ?? 'own_scheduler') !== 'own_scheduler'
    if (!antwork) {
      try {
        await navigator.clipboard.writeText(t('setup.promptText', { name: r.name, id: r.id }))
        toast.success(t('runNow.promptCopied', { ai: aiName(r, tr) }))
      } catch {
        // error-reporting: log-only — a browser that refuses the clipboard; the setup steps have the prompt.
        onNoClipboard?.()
      }
      return
    }
    setBusy(r.id)
    try {
      const data = await call(`/${r.id}/run`, { method: 'POST' })
      if (data.outcome === 'fired') {
        // The session link of the run just started (runs are newest first), when the AI returned one (Claude).
        const session = (data.routine as PublicRoutine | undefined)?.runs?.[0]?.sessionUrl
        toast.success(
          t('runNow.started', { ai: aiName(r, tr) }),
          session ? { action: { label: t('runNow.watch', { ai: aiName(r, tr) }), onClick: () => window.open(session, '_blank', 'noopener') } } : undefined,
        )
      } else if (data.outcome === 'already_fired') toast.success(t('runNow.already'))
      else if (data.outcome === 'retry') toast.message(t('runNow.retry'))
      else if (data.outcome === 'fire_failed') toast.error(tr(`runsExtra.reasons.${data.reason ?? 'other'}`))
      await load()
    } catch (error) {
      // error-reporting: log-only — a refusal (paused, no access) worded by the server.
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  return { user, authLoading, rows, loadError, busy, upgradeUrl, setUpgradeUrl, ais, call, load, toggle, remove, runNow, t, tr }
}
