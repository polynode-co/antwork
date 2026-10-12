import { getAdminDb } from '@/lib/firebase-admin'
import { PreflightRejectionError } from '@/lib/platforms/common/error-parser'
import { altTextProblem, type AltTextPlatform } from './alt-text'

/**
 * Alt text for a post's attachments, read from the media library.
 *
 * One query per 30 URLs (Firestore's `in` cap), so one query for any post a
 * platform accepts — the same `workspaceId` + `url in` shape the duration
 * lookup uses, served by single-field indexes.
 *
 * Best-effort, like the duration lookup: a URL with no library doc, or a doc
 * with no alt text, is simply absent, and absent means "send nothing". A
 * Firestore failure returns what was gathered rather than throwing; publishing
 * an image without its description is better than not publishing it.
 */
export async function getMediaAltTextsByUrl(
  workspaceId: string,
  urls: string[]
): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  if (!workspaceId || urls.length === 0) return found

  const unique = Array.from(new Set(urls.filter(Boolean)))

  for (let start = 0; start < unique.length; start += 30) {
    const chunk = unique.slice(start, start + 30)
    try {
      const snap = await getAdminDb()
        .collection('media')
        .where('workspaceId', '==', workspaceId)
        .where('url', 'in', chunk)
        .get()

      snap.docs.forEach((doc) => {
        const data = doc.data()
        const url = data?.url
        const altText = typeof data?.altText === 'string' ? data.altText.trim() : ''
        if (typeof url === 'string' && altText) found.set(url, altText)
      })
    } catch (error) {
      // error-reporting: log-only — a failed lookup degrades to "no alt text",
      // the same state as an image nobody described. Nothing is refused on it.
      console.warn('[media-alt-text] lookup failed; publishing without alt text for this batch:', error)
      return found
    }
  }

  return found
}

/**
 * The alt text to send with one attachment, or undefined for none.
 *
 * Over the platform's cap is a pre-flight refusal, not a truncation: a cut-off
 * description is a wrong one. Asked per item actually being sent, so a long
 * description on an attachment this platform drops never blocks the post.
 */
export function altTextToSend(
  platform: AltTextPlatform,
  altTexts: Map<string, string>,
  mediaUrl: string
): string | undefined {
  const text = altTexts.get(mediaUrl)
  if (!text) return undefined
  const problem = altTextProblem(platform, text)
  if (problem) throw new PreflightRejectionError(problem)
  return text
}
