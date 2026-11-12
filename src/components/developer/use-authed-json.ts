'use client'

import { useCallback } from 'react'
import { useAuth } from '@/components/auth/auth-context'

/**
 * `fetch` with the signed-in user's Firebase token, answering the parsed JSON
 * or throwing the server's own `error` text. The Developer pages' one way to
 * call `/api/user/api-keys` and `/api/workspace/[id]/webhooks`.
 */
export function useAuthedJson() {
  const { user } = useAuth()
  return useCallback(
    async (url: string, init: RequestInit = {}) => {
      if (!user) throw new Error('Not signed in')
      const token = await user.getIdToken()
      const res = await fetch(url, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      })
      const data = await res
        .json()
        // error-reporting: log-only — a non-JSON answer falls through to the status check below.
        .catch(() => ({}))
      if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`)
      return data
    },
    [user],
  )
}
