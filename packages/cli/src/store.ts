import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * What the CLI keeps between runs.
 *
 * Only the refresh token is durable. Access tokens live 5 minutes and are never
 * written to disk — there is no point, and a file that lives longer than its
 * contents are valid is just a thing to leak.
 */
export interface Credentials {
  /** From dynamic client registration. Reused across logins on this machine. */
  clientId: string
  /** Opaque, 30-day TTL, rotated on every use. */
  refreshToken: string
  /** Scopes actually granted, so we can tell the user what they consented to. */
  scope: string
  /** Which server these belong to — guards against a dev token used against prd. */
  mcpUrl: string
  updatedAt: string
}

function credentialsPath(): string {
  return process.env.ANTWORK_CREDENTIALS || join(homedir(), '.antwork', 'credentials.json')
}

export function load(): Credentials | null {
  try {
    const raw = readFileSync(credentialsPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<Credentials>
    if (!parsed.clientId || !parsed.refreshToken) return null
    return parsed as Credentials
  } catch {
    // Absent or unreadable is simply "not logged in". A corrupt file is the same
    // situation from the user's point of view — `antwork login` fixes both — and
    // there is no failure here worth a stack trace.
    return null
  }
}

/**
 * Persist credentials, atomically and privately.
 *
 * Atomic because refresh tokens ROTATE on every use: the server revokes the old
 * one the moment it issues a new one, with only a 30-second grace. A partial
 * write here — process killed mid-`writeFileSync` — would leave a file that
 * parses to nothing while the only valid token has already been consumed, and
 * the user is silently logged out. Write to a temp file, then `rename`, which is
 * atomic within a filesystem.
 *
 * 0600 because this is a bearer credential for the user's whole account.
 */
export function save(credentials: Credentials): void {
  const path = credentialsPath()
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })

  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 })
  try {
    renameSync(tmp, path)
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {
      // Best effort: the rename already failed, and reporting a cleanup failure
      // on top of it would bury the real error.
    }
    throw error
  }
  chmodSync(path, 0o600)
}

export function clear(): void {
  try {
    unlinkSync(credentialsPath())
  } catch {
    // Already gone is the desired end state.
  }
}

export function location(): string {
  return credentialsPath()
}
