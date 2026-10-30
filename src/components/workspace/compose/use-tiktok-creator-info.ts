'use client'

import React from 'react'
import type { TikTokCreatorInfo, TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'

/** Creator info plus the account's last answers that still apply, for a one-tap fill. */
export type TikTokComposerCreatorInfo = TikTokCreatorInfo & { lastSettings?: TikTokPostConfig | null }

interface TokenSource {
  getIdToken: () => Promise<string>
}

interface Options {
  /** Selected TikTok account ids. Each is fetched as soon as it appears. */
  accountIds: string[]
  user: TokenSource | null | undefined
  workspaceId: string | undefined
  onMaxDurationChange?: (accountId: string, maxDurationSec: number | null) => void
}

/**
 * TikTok's per-creator posting options for the composer's Options panel.
 *
 * Deliberately session state, not the localStorage cache the Pinterest boards
 * use: the answer changes when the creator flips their account between public
 * and private, TikTok rate-limits the endpoint to 20 calls a minute, and
 * publishing against a stale option list is the exact failure this call exists
 * to prevent.
 *
 * Each account is requested ONCE per mount, success or failure. A failure
 * stays failed until the person presses "Try again" (`retry`). The previous
 * version cleared its "already fetched" marker on error so a later render could
 * retry, and the effect depended on the loading map, so the `loading: false`
 * that ended a failed request re-ran the effect, which fetched again: a 502
 * from creator-info turned into a request loop.
 */
export function useTiktokCreatorInfo({ accountIds, user, workspaceId, onMaxDurationChange }: Options) {
  const [creatorInfo, setCreatorInfo] = React.useState<Record<string, TikTokComposerCreatorInfo>>({})
  const [loading, setLoading] = React.useState<Record<string, boolean>>({})
  const [failed, setFailed] = React.useState<Record<string, boolean>>({})
  // Accounts already requested this mount. Never cleared on failure; only
  // `retry` removes an entry, and it re-adds it synchronously by fetching.
  const attemptedRef = React.useRef<Set<string>>(new Set())

  // Held in a ref so a parent passing a fresh inline callback each render does
  // not change `fetchOne`'s identity.
  const onMaxDurationRef = React.useRef(onMaxDurationChange)
  React.useEffect(() => {
    onMaxDurationRef.current = onMaxDurationChange
  }, [onMaxDurationChange])

  const fetchOne = React.useCallback(
    async (accountId: string) => {
      if (!user || !workspaceId || attemptedRef.current.has(accountId)) return
      attemptedRef.current.add(accountId)
      setLoading(prev => ({ ...prev, [accountId]: true }))
      setFailed(prev => {
        if (!prev[accountId]) return prev
        const next = { ...prev }
        delete next[accountId]
        return next
      })

      try {
        const token = await user.getIdToken()
        const response = await fetch(
          `/api/socials/tiktok/creator-info?accountId=${encodeURIComponent(accountId)}&workspaceId=${encodeURIComponent(workspaceId)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        if (!response.ok) {
          // error-reporting: log-only — TikTok refusing (rate limit, expired
          // token, upstream 5xx) is a platform outcome, and the route reports
          // its own failures server-side. The panel shows the note + retry.
          setFailed(prev => ({ ...prev, [accountId]: true }))
          return
        }
        const info = (await response.json()) as TikTokComposerCreatorInfo
        setCreatorInfo(prev => ({ ...prev, [accountId]: info }))
        onMaxDurationRef.current?.(accountId, info.maxVideoPostDurationSec)
      } catch {
        // error-reporting: log-only — a failed fetch leaves the picker empty
        // with the note and a "Try again", which is the whole outcome.
        setFailed(prev => ({ ...prev, [accountId]: true }))
      } finally {
        setLoading(prev => ({ ...prev, [accountId]: false }))
      }
    },
    [user, workspaceId]
  )

  // Fetch as soon as a TikTok account is selected. No other platform does this
  // on selection (Pinterest's boards come from a cache or a manual refresh),
  // but the privacy picker cannot be rendered at all without it. `fetchOne` is
  // a no-op for an account already attempted, so re-running this is harmless.
  const accountKey = accountIds.join(',')
  React.useEffect(() => {
    if (!accountKey) return
    accountKey.split(',').forEach(id => {
      void fetchOne(id)
    })
  }, [accountKey, fetchOne])

  const retry = React.useCallback(
    (accountId: string) => {
      if (loading[accountId]) return
      attemptedRef.current.delete(accountId)
      void fetchOne(accountId)
    },
    [fetchOne, loading]
  )

  return { creatorInfo, loading, failed, retry }
}
