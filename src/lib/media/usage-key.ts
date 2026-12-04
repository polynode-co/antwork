/**
 * What "this post uses this file" is matched on: the storage URL without its
 * query string.
 *
 * The library keeps `...file.mp4?alt=media` while a post keeps the same file
 * with a `&token=`, so comparing whole URLs finds nothing. The server's delete
 * check (`findPostsUsingMedia`) and the browser's usage count both match on
 * this key, so a file the page shows as unused is one the delete accepts.
 */
export function mediaUsageKey(url: unknown): string {
  return String(url ?? '').split('?')[0]
}

/** How many of these posts carry each file, keyed by `mediaUsageKey`. */
export function countMediaUsage(
  posts: Iterable<{ content?: { mediaUrls?: unknown } | null }>
): Map<string, number> {
  const usage = new Map<string, number>()
  for (const post of posts) {
    const urls = post.content?.mediaUrls
    if (!Array.isArray(urls)) continue
    for (const key of new Set(urls.map(mediaUsageKey))) {
      if (key) usage.set(key, (usage.get(key) ?? 0) + 1)
    }
  }
  return usage
}
