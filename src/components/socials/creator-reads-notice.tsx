'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Info, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { reportClientFailure } from '@/lib/client-failure'
import { markConnectStarted } from '@/lib/connections/pending-connect'
import { fetchWorkspaceAccounts, onAccountsChanged, peekWorkspaceAccounts } from '@/lib/socials/workspace-accounts-client'
import type { SocialAccount } from '@/types/database'
import { fetchConnectTicket, reauthConnectUrl } from '@/lib/socials/connect-ticket-client'

const dismissKey = (workspaceId: string, accountId: string) => `antwork:creator-reads-notice:${workspaceId}:${accountId}`

/** The account the notice names, if any, and whether it was dismissed in this browser. */
function noticeOf(
  { accounts, creatorReadsReconnectAccountId: id }: { accounts: SocialAccount[]; creatorReadsReconnectAccountId: string | null },
  workspaceId: string
): { target: { id: string; name: string } | null; dismissed: boolean } {
  const account = id ? accounts.find((a) => a.id === id) : undefined
  if (!account) return { target: null, dismissed: true }
  let dismissed = false
  try {
    dismissed = window.localStorage.getItem(dismissKey(workspaceId, account.id)) !== null
  } catch {
    // error-reporting: log-only — storage blocked; the notice shows and is dismissed per visit.
  }
  return { target: { id: account.id, name: account.accountName }, dismissed }
}

/**
 * "Reconnect Instagram to read other creators", once (#2765).
 *
 * Reading another Instagram creator (Business Discovery, #2526) runs only on
 * the Facebook-based login, and every Instagram account connected before
 * 2026-11-09 is on the Instagram login. The AI's refusal carries the reconnect
 * link only once someone asks; this says it before they ask. The server names the account (`creatorReadsReconnectAccountId`) only
 * for a paid workspace with no Instagram account able to read, so this never
 * shows where the reconnect would unlock nothing. Dismissed for good per
 * account; it also goes away once the account is moved.
 */
export function CreatorReadsNotice({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('socials.creatorReadsNotice')
  const { user } = useAuth()
  // From an answer already in (the workspace layout starts the read early), so
  // the notice is in the first frame rather than pushing the page down after
  // it. The layout renders this only in the browser, so storage is readable.
  const [initial] = useState(() => {
    const answer = peekWorkspaceAccounts(user?.uid, workspaceId)
    return answer ? noticeOf(answer, workspaceId) : null
  })
  const [target, setTarget] = useState<{ id: string; name: string } | null>(initial?.target ?? null)
  const [dismissed, setDismissed] = useState(initial?.dismissed ?? true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    const load = () => {
      void fetchWorkspaceAccounts(user, workspaceId)
        .then((answer) => {
          if (cancelled) return
          const next = noticeOf(answer, workspaceId)
          setTarget(next.target)
          if (next.target) setDismissed(next.dismissed)
        })
        .catch(() => {
          // error-reporting: log-only — an advisory notice; the Connections page reports its own read.
        })
    }
    load()
    const off = onAccountsChanged(load)
    return () => {
      cancelled = true
      off()
    }
  }, [user, workspaceId])

  if (!target || dismissed) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(dismissKey(workspaceId, target.id), String(Date.now()))
    } catch {
      // error-reporting: log-only — storage blocked; dismissed for this visit only.
    }
  }

  // The same move as "Reconnect with Facebook login" in the account's menu:
  // a reconnect onto Unified Login, same account doc, posts and schedule kept.
  const reconnect = async () => {
    if (!user || busy) return
    setBusy(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch(
        `/api/socials/${encodeURIComponent(target.id)}/reauthenticate?workspaceId=${encodeURIComponent(workspaceId)}&userId=${encodeURIComponent(user.uid)}`,
        { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
      )
      const data = (await response.json().catch(() => {
        // error-reporting: log-only — a non-JSON body falls to the status check below, which reports.
        return {}
      })) as { redirectUrl?: string; error?: string }
      if (!response.ok || !data.redirectUrl) throw new Error(data.error || `reauthenticate ${response.status}`)
      const url = reauthConnectUrl(data.redirectUrl, await fetchConnectTicket(user, workspaceId), { loginVia: 'unified' })
      markConnectStarted('instagram')
      window.location.href = url.toString()
    } catch (error) {
      reportClientFailure(error, 'creator_reads_notice.reconnect')
      setBusy(false)
    }
  }

  return (
    <div role="status" className="flex items-center gap-3 border-b border-rule bg-white px-4 py-2.5 sm:px-6">
      <Info className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden />
      <p className="min-w-0 flex-1 font-sans text-[13px] text-ink">
        <span className="font-semibold">{t('title')}</span>{' '}
        <span className="text-ink-soft">{t('body', { accountName: target.name })}</span>
      </p>
      <button
        type="button"
        onClick={() => void reconnect()}
        disabled={busy}
        className="shrink-0 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline disabled:opacity-60"
      >
        {t('cta')}
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('dismiss')}
        className="shrink-0 rounded-[4px] p-1 text-ink-soft hover:bg-paper hover:text-ink"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}
