import { gzipSync } from 'node:zlib'
import { GoogleAuth } from 'google-auth-library'
import type { UserRecord } from 'firebase-admin/auth'
import { getAdminAuth, getAdminStorage } from '@/lib/firebase-admin'

/**
 * The weekly off-site copy (the infrastructure repo): a Firestore export and
 * every Firebase Auth user, written to a bucket in another project.
 *
 * Firestore's own backups and point-in-time recovery live in this project and
 * region, and hold no Auth users. This is the copy that survives losing either.
 */

const FIRESTORE_API = 'https://firestore.googleapis.com/v1'

/** How long the run waits on the export before leaving it to finish alone. */
const EXPORT_WAIT_MS = 4 * 60 * 1000
const EXPORT_POLL_MS = 10 * 1000

export interface OffsiteBackupResult {
  bucket: string
  stamp: string
  firestoreExport: { operation: string; state: 'done' | 'running' }
  authUsers: { file: string; count: number }
}

/** `2026-11-08T05-00-00Z`: sortable, and one folder per run. */
export function backupStamp(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/:/g, '-')
}

/** One user in `firebase auth:import`'s JSON shape, so a restore needs no conversion. */
export function toImportRecord(user: UserRecord): Record<string, unknown> {
  return {
    localId: user.uid,
    email: user.email,
    emailVerified: user.emailVerified,
    displayName: user.displayName,
    photoUrl: user.photoURL,
    phoneNumber: user.phoneNumber,
    disabled: user.disabled,
    createdAt: user.metadata.creationTime ? String(Date.parse(user.metadata.creationTime)) : undefined,
    lastSignedInAt: user.metadata.lastSignInTime ? String(Date.parse(user.metadata.lastSignInTime)) : undefined,
    customAttributes: user.customClaims ? JSON.stringify(user.customClaims) : undefined,
    providerUserInfo: user.providerData.map((p) => ({
      providerId: p.providerId,
      rawId: p.uid,
      email: p.email,
      displayName: p.displayName,
      photoUrl: p.photoURL,
    })),
  }
}

async function allAuthUsers(): Promise<UserRecord[]> {
  const auth = getAdminAuth()
  const users: UserRecord[] = []
  let pageToken: string | undefined
  do {
    const page = await auth.listUsers(1000, pageToken)
    users.push(...page.users)
    pageToken = page.pageToken
  } while (pageToken)
  return users
}

async function accessToken(): Promise<string> {
  const client = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }).getClient()
  const { token } = await client.getAccessToken()
  if (!token) throw new Error('no access token for the Firestore export')
  return token
}

async function firestoreCall(token: string, url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  })
  const body = (await res.json().catch(() => {
    // error-reporting: log-only — an unreadable body still fails below on the
    // status, and the run's 500 is what reports it.
    return {}
  })) as Record<string, unknown>
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${JSON.stringify(body).slice(0, 300)}`)
  return body
}

/**
 * Start the export and wait a few minutes for it. A failed export throws; one
 * still running when the wait ends is reported as `running`, not as a failure.
 */
async function exportFirestore(
  projectId: string,
  outputUriPrefix: string,
  wait: { ms: number; pollMs: number; sleep: (ms: number) => Promise<void> },
): Promise<OffsiteBackupResult['firestoreExport']> {
  const token = await accessToken()
  const started = await firestoreCall(
    token,
    `${FIRESTORE_API}/projects/${projectId}/databases/(default):exportDocuments`,
    { method: 'POST', body: JSON.stringify({ outputUriPrefix }) },
  )
  const operation = String(started.name)
  for (let waited = 0; waited < wait.ms; waited += wait.pollMs) {
    await wait.sleep(wait.pollMs)
    const op = await firestoreCall(token, `${FIRESTORE_API}/${operation}`)
    if (op.done) {
      if (op.error) throw new Error(`Firestore export failed: ${JSON.stringify(op.error).slice(0, 300)}`)
      return { operation, state: 'done' }
    }
  }
  return { operation, state: 'running' }
}

export async function runOffsiteBackup(opts: {
  bucket: string
  projectId: string
  now?: Date
  sleep?: (ms: number) => Promise<void>
}): Promise<OffsiteBackupResult> {
  const stamp = backupStamp(opts.now ?? new Date())
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))

  // Auth first: it is ours to write and fast, and a failed export must not
  // cost the one copy of the users that exists nowhere else.
  const users = await allAuthUsers()
  const file = `auth/${stamp}.json.gz`
  await getAdminStorage()
    .bucket(opts.bucket)
    .file(file)
    .save(gzipSync(JSON.stringify({ users: users.map(toImportRecord) })), {
      contentType: 'application/json',
      metadata: { contentEncoding: 'gzip' },
      resumable: false,
    })

  const firestoreExport = await exportFirestore(opts.projectId, `gs://${opts.bucket}/firestore/${stamp}`, {
    ms: EXPORT_WAIT_MS,
    pollMs: EXPORT_POLL_MS,
    sleep,
  })

  return { bucket: opts.bucket, stamp, firestoreExport, authUsers: { file, count: users.length } }
}
