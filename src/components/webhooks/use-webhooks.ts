'use client'

import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useAuthedJson } from '@/components/developer/use-authed-json'
import { reportHandledError } from '@/lib/error-reporting'
import type { DeliveryView, WebhookView } from '@/lib/webhooks/display'
import type { CreatedWebhook } from './webhook-parts'

/**
 * This workspace's webhooks and every action on one, over
 * `/api/workspace/[workspaceId]/webhooks` (the engine `/api/v1/webhooks`
 * shares). The list page and a webhook's own page both read through it.
 */
export function useWebhooks(workspaceId: string) {
  const { user } = useAuth()
  const json = useAuthedJson()
  const base = `/api/workspace/${workspaceId}/webhooks`
  const call = useCallback((path: string, init?: RequestInit) => json(`${base}${path}`, init), [json, base])

  const [rows, setRows] = useState<WebhookView[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await call('')
      setRows(data.webhooks ?? [])
      setLoadError(null)
    } catch (error) {
      // error-reporting: log-only — a member without settings rights is refused here, and the page says so.
      setLoadError(error instanceof Error ? error.message : 'Request failed')
      setRows([])
    }
  }, [call])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  const loadDeliveries = useCallback(async (id: string): Promise<DeliveryView[]> => {
    const data = await call(`/${id}/deliveries`)
    return data.deliveries ?? []
  }, [call])

  /** Adds it, then sends it a test so the user sees one arrive before any real event. */
  const create = useCallback(
    async (input: { url: string; description: string; events: string[] }): Promise<CreatedWebhook> => {
      const data = await call('', {
        method: 'POST',
        body: JSON.stringify({ url: input.url, events: input.events, description: input.description || undefined }),
      })
      let testEventId: string | null = null
      try {
        testEventId = (await call(`/${data.webhook.id}/test`, { method: 'POST' })).eventId ?? null
      } catch (error) {
        // The webhook exists; Send test on it tries again, and the dialog says the test did not go.
        reportHandledError(error, 'ui.webhooks.first_test')
      }
      await load()
      return { webhook: data.webhook, secret: data.secret, testEventId }
    },
    [call, load],
  )

  const sendTest = useCallback(async (id: string): Promise<string> => (await call(`/${id}/test`, { method: 'POST' })).eventId, [call])

  const update = useCallback(
    async (id: string, patch: { status?: 'active' | 'disabled'; events?: string[] }) => {
      const data = await call(`/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })
      setRows(rs => rs?.map(r => (r.id === id ? { ...r, ...data.webhook } : r)) ?? rs)
    },
    [call],
  )

  const remove = useCallback(
    async (id: string) => {
      await call(`/${id}`, { method: 'DELETE' })
      setRows(rs => rs?.filter(r => r.id !== id) ?? rs)
    },
    [call],
  )

  const rotateSecret = useCallback(async (id: string): Promise<string> => (await call(`/${id}/rotate-secret`, { method: 'POST' })).secret, [call])

  return { rows, loadError, load, loadDeliveries, create, sendTest, update, remove, rotateSecret }
}
