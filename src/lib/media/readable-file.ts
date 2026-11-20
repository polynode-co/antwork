/**
 * A picked file's size, once the browser can actually read it.
 *
 * Chrome does not keep a size for a file that lives on disk: every read of
 * `file.size` asks the disk again, and answers 0 when the file is not there to
 * be read at that moment. So a file that is still being written when it is
 * handed to the page (a browser agent that saves a file and sets it on the
 * input in one go, a sync client still materialising it) reads 0 on the first
 * look and its real size a moment later.
 *
 * That is #3061: `/api/media/upload-url` refused real files of 170 KB to 11 MB
 * as `size_invalid`, while the failure reported right after carried their real
 * size. Both people had several picks land within a second of each other, on
 * Chrome for Windows, and a retry by hand met the same race.
 *
 * So a size of 0 is not sent. The file is looked at again for a few seconds,
 * until it reads the same positive size twice, and a file that never does is
 * refused here, by name, as one that could not be read.
 */

/** How often a file that read as empty is looked at again. */
const SETTLE_INTERVAL_MS = 250
/** How long it gets to become readable: 5 seconds. */
const SETTLE_ATTEMPTS = 20

/** A picked file the browser could not read: empty, or gone from disk. */
export class UnreadableFileError extends Error {
  readonly code = 'file_unreadable'

  constructor(fileName?: string) {
    super(fileName ? `The file "${fileName}" could not be read` : 'The file could not be read')
    this.name = 'UnreadableFileError'
  }
}

/** By name too: a class crossing a bundle chunk is not always `instanceof` itself. */
export function isUnreadableFileError(error: unknown): boolean {
  return (
    error instanceof UnreadableFileError ||
    (error as { name?: unknown } | null)?.name === 'UnreadableFileError'
  )
}

const readSize = (file: { size: number }): number => {
  const size = file.size
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 0
}

/**
 * The size to declare for `file`. A file that reads a positive size straight
 * away costs nothing. One that reads as empty is read again until two looks
 * in a row agree on a positive size, so a file caught mid-write is not sent
 * half-written either.
 *
 * @throws UnreadableFileError when it still reads as empty after the wait.
 */
export async function settledFileSize(
  file: { size: number; name?: string },
  options: { attempts?: number; intervalMs?: number; sleep?: (ms: number) => Promise<void>; signal?: AbortSignal } = {}
): Promise<number> {
  const first = readSize(file)
  if (first > 0) return first

  const attempts = options.attempts ?? SETTLE_ATTEMPTS
  const intervalMs = options.intervalMs ?? SETTLE_INTERVAL_MS
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  let previous = 0
  for (let attempt = 0; attempt < attempts; attempt++) {
    await sleep(intervalMs)
    options.signal?.throwIfAborted()
    const size = readSize(file)
    if (size > 0 && size === previous) return size
    previous = size
  }
  throw new UnreadableFileError(file.name)
}
