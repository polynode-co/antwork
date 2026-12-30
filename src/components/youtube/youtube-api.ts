import type { User } from 'firebase/auth'
import type { UploadView } from '@/lib/youtube-uploads/view'
import type { ReviewVideo } from '@/lib/youtube-uploads/list'

/** What the YouTube routes answer when they refuse: a `code` the page words itself. */
export interface Refusal {
  ok: false
  code: string
  field?: string
  video?: ReviewVideo
  upload?: UploadView
}

export type Answer<T> = ({ ok: true } & T) | Refusal

/** One call to `/api/workspace/{id}/youtube…`. A refusal is an answer; anything else throws. */
export async function youtubeApi<T = object>(
  user: User,
  workspaceId: string,
  path: string,
  init: { method?: string; body?: Record<string, unknown> } = {},
): Promise<Answer<T>> {
  const response = await fetch(`/api/workspace/${encodeURIComponent(workspaceId)}/youtube${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  })
  const body = (await response
    .json()
    // error-reporting: log-only — an answer without a body is handled by its status just below.
    .catch(() => null)) as (Record<string, unknown> & { code?: unknown }) | null
  if (response.ok && body) return { ...(body as T), ok: true }
  if (typeof body?.code === 'string') return { ...(body as unknown as Refusal), ok: false }
  throw new Error(`youtube page: ${init.method ?? 'GET'} answered ${response.status}`)
}

/** The menu's count follows the page: it is told, not asked again. */
export const READY_COUNT_EVENT = 'antwork:youtube-ready'

export function announceReadyCount(workspaceId: string, count: number): void {
  window.dispatchEvent(new CustomEvent(READY_COUNT_EVENT, { detail: { workspaceId, count } }))
}
