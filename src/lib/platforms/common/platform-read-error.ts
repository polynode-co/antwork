/**
 * A platform refused or failed a read of an account's own posts.
 *
 * Thrown by a fetcher instead of returning an empty list, so a caller can tell
 * "the platform answered with no posts" from "the platform did not answer".
 * The two used to look the same, and the second was cached as the first.
 */
export class PlatformReadError extends Error {
  readonly platform: string
  readonly status: number

  constructor(platform: string, status: number, detail: string) {
    super(`${platform} read failed (${status}): ${detail}`)
    this.name = 'PlatformReadError'
    this.platform = platform
    this.status = status
  }
}

/**
 * Whether an error is a `PlatformReadError`. By shape as well as `instanceof`,
 * because a class thrown in one Next chunk is not `instanceof` the copy in
 * another (`project_bundle_instanceof_hazard`).
 */
export function isPlatformReadError(error: unknown): error is PlatformReadError {
  if (error instanceof PlatformReadError) return true
  const e = error as { name?: unknown; status?: unknown; platform?: unknown } | null
  return !!e && e.name === 'PlatformReadError' && typeof e.status === 'number' && typeof e.platform === 'string'
}
