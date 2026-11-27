/**
 * Run a batch of uploads a few at a time, and hear about each as it settles.
 *
 * Compose used to start every picked file at once. On 2026-11-27 twenty
 * videos picked on a phone split one slow uplink twenty ways, every file's
 * stall watchdog ran from the moment of the pick, and all twenty failed
 * (#3517). With a limit, a file's watchdog starts when its own upload does, a
 * dropped connection costs only the files in flight, and a file that lands is
 * handed back at once instead of after the slowest one.
 */

/**
 * The post's media with a batch's files in the order they were picked, though
 * they land in whatever order the network finishes them. `landed` is the
 * batch by pick position (`undefined` for a file not in yet or failed);
 * `added` is the file that just landed. A batch file the user has since
 * removed from the post stays removed.
 */
export function placeInPickOrder(
  current: readonly string[],
  landed: readonly (string | undefined)[],
  added: string
): string[] {
  const present = new Set(current)
  const batch = landed.filter(
    (url, i): url is string => !!url && (url === added || present.has(url)) && landed.indexOf(url) === i
  )
  const inBatch = new Set(batch)
  const rest = current.filter((url) => !inBatch.has(url))
  // Where the batch already sits on the post, or the end for its first file.
  const firstAt = current.findIndex((url) => inBatch.has(url))
  const at = firstAt === -1 ? rest.length : firstAt
  return [...rest.slice(0, at), ...batch, ...rest.slice(at)]
}

/** Uploads in flight at once. */
export const UPLOAD_CONCURRENCY = 3

export async function settleInTurns<T, R>(
  items: readonly T[],
  run: (item: T, index: number) => Promise<R>,
  options: {
    /** How many run at once. Default `UPLOAD_CONCURRENCY`. */
    limit?: number
    /** Awaited before each item starts, e.g. until a hidden page is visible again. */
    beforeEach?: () => Promise<void>
    /** Told each outcome as it happens. Must not throw. */
    onSettled?: (result: PromiseSettledResult<R>, index: number) => void
  } = {}
): Promise<PromiseSettledResult<R>[]> {
  const limit = Math.max(1, Math.floor(options.limit ?? UPLOAD_CONCURRENCY))
  const results = new Array<PromiseSettledResult<R>>(items.length)
  let next = 0

  const lane = async () => {
    while (next < items.length) {
      const index = next++
      let result: PromiseSettledResult<R>
      try {
        await options.beforeEach?.()
        result = { status: 'fulfilled', value: await run(items[index], index) }
      } catch (reason) {
        // error-reporting: log-only — handed back as a settled result, which
        // the caller reports per file.
        result = { status: 'rejected', reason }
      }
      results[index] = result
      options.onSettled?.(result, index)
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
  return results
}
