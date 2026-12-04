import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { composeUrl } from '@/lib/compose/compose-focus'

/** A TikTok post refused for having no audience chosen (the dispatch guard's code). */
export const TIKTOK_AUDIENCE_CODE = 'tiktok_privacy_required'

type Row = { postId?: unknown; code?: unknown; error?: unknown }

/**
 * The post refused for having no TikTok audience, or null. A `postIds` answer
 * names it in `results[]`; a one-post answer (`/api/posts/update`'s `code`,
 * `/api/posts/retry`'s `code`) does not, so the caller passes the post it sent.
 */
export function tiktokAudienceRefusal(body: unknown, postId?: string | null): string | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Row & { results?: unknown }
  if (Array.isArray(b.results)) {
    const row = (b.results as Row[]).find((r) => !!r && typeof r === 'object' && r.code === TIKTOK_AUDIENCE_CODE)
    if (row && typeof row.postId === 'string') return row.postId
  }
  if ((b.code === TIKTOK_AUDIENCE_CODE || b.error === TIKTOK_AUDIENCE_CODE) && postId) return postId
  return null
}

/**
 * The answer with this refusal's sentence, top level and per `results[]` row,
 * replaced by `text` (the web wording), so a several-version toast that
 * quotes each version's reason says it as the one-post toast does. Anything
 * else is returned as it came.
 */
export function rewordTikTokAudience<T>(body: T, text: string): T {
  if (!body || typeof body !== 'object') return body
  const b = body as Row & { results?: unknown }
  const reword = (r: Row) => (r && typeof r === 'object' && r.code === TIKTOK_AUDIENCE_CODE ? { ...r, error: text } : r)
  return {
    ...reword(b),
    ...(Array.isArray(b.results) ? { results: (b.results as Row[]).map(reword) } : {}),
  } as T
}

/** The post open in the composer with its settings, where the audience is chosen. */
export function tiktokAudienceHref(workspaceId: string | null | undefined, postId: string): string | null {
  return composeUrl(workspaceId, postId, 'settings', '')
}

/**
 * The refusal's toast in the web app's own words (`posts.details.tiktokAudience`,
 * not the server's sentence, which is written for an AI assistant), with an
 * action that opens the post where its audience is chosen. The choice stays
 * the person's, per post: nothing here picks one.
 */
export function offerTikTokAudience(opts: {
  message: string
  description?: ReactNode
  workspaceId?: string | null
  postId: string
  label: string
}): void {
  const { message, description, workspaceId, postId, label } = opts
  const href = tiktokAudienceHref(workspaceId, postId)
  toast.error(message, {
    ...(description ? { description } : {}),
    duration: 20000,
    ...(href ? { action: { label, onClick: () => window.location.assign(href) } } : {}),
  })
}
