import { detectMediaTypeFromPath, type MediaType } from '@/lib/platforms/common/media-specs'

/**
 * The media types of what a post already carries, read off its URLs.
 *
 * Storage URLs encode the object path (`workspaces%2F…%2Fclip.mp4?alt=media`),
 * so the extension is only readable after the query is dropped and the path
 * decoded. A URL whose type cannot be read is left out rather than guessed: the
 * picker counts these against per-post limits, and a wrong guess would refuse a
 * file the platform accepts.
 */
export function attachedMediaTypes(urls: string[]): MediaType[] {
  const types: MediaType[] = []
  for (const url of urls) {
    if (!url) continue
    const path = url.split('?')[0]
    let decoded = path
    try {
      decoded = decodeURIComponent(path)
    } catch {
      // error-reporting: log-only — an undecodable path is tested as-is.
    }
    const type = detectMediaTypeFromPath(decoded)
    if (type) types.push(type)
  }
  return types
}
