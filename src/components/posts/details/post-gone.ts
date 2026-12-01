'use client'

import { createContext, useContext } from 'react'

/**
 * A post deleted elsewhere (MCP, the REST API, another tab) stays in a
 * workspace list this tab loaded before (#3680). The details page's own reads
 * are the first to hear: one that answers 404 `post_not_found` calls the
 * page's `gone()`, which shows the missing screen and refreshes the list.
 */

/**
 * True when a read of the post answered 404 `post_not_found`: the post was
 * deleted. Reads the body from a clone, so the caller can still read it.
 */
export async function answersPostGone(res: Pick<Response, 'status' | 'clone'>): Promise<boolean> {
  if (res.status !== 404) return false
  try {
    const body = (await res.clone().json()) as { code?: unknown } | null
    return body?.code === 'post_not_found'
  } catch {
    // error-reporting: log-only — a 404 without our JSON body is not a deleted post.
    return false
  }
}

/** `gone()` of the details page around this panel; a no-op anywhere else. */
export const PostGoneContext = createContext<() => void>(() => {})
export const usePostGone = () => useContext(PostGoneContext)
