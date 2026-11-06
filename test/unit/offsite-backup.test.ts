/**
 * The weekly off-site copy (terraform/app/backup.tf): Auth users in the shape
 * `firebase auth:import` reads, written before the Firestore export starts,
 * and an export failure that fails the run.
 */
import { gunzipSync } from 'node:zlib'

const save = jest.fn().mockResolvedValue(undefined)
const file = jest.fn(() => ({ save }))
const listUsers = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminAuth: () => ({ listUsers }),
  getAdminStorage: () => ({ bucket: () => ({ file }) }),
}))
jest.mock('google-auth-library', () => ({
  GoogleAuth: jest.fn().mockImplementation(() => ({
    getClient: async () => ({ getAccessToken: async () => ({ token: 't' }) }),
  })),
}))

import { backupStamp, runOffsiteBackup, toImportRecord } from '@/lib/backup/offsite-backup'

const user = (uid: string) => ({
  uid,
  email: `${uid}@x.test`,
  emailVerified: true,
  displayName: 'U',
  photoURL: undefined,
  phoneNumber: undefined,
  disabled: false,
  metadata: { creationTime: 'Thu, 05 Nov 2026 10:00:00 GMT', lastSignInTime: undefined },
  customClaims: undefined,
  providerData: [{ providerId: 'google.com', uid: 'g-1', email: `${uid}@x.test`, displayName: 'U', photoURL: undefined }],
})

const fetchMock = jest.fn()
global.fetch = fetchMock as unknown as typeof fetch
const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 403, json: async () => body })
const noSleep = async () => {}

beforeEach(() => {
  jest.clearAllMocks()
  listUsers
    .mockResolvedValueOnce({ users: [user('a'), user('b')], pageToken: 'next' })
    .mockResolvedValueOnce({ users: [user('c')], pageToken: undefined })
})

it('stamps each run with a sortable, colon-free folder name', () => {
  expect(backupStamp(new Date('2026-11-08T05:00:00.123Z'))).toBe('2026-11-08T05-00-00Z')
})

it('writes users in auth:import shape', () => {
  const record = toImportRecord(user('a') as never)
  expect(record).toMatchObject({
    localId: 'a',
    email: 'a@x.test',
    createdAt: String(Date.parse('Thu, 05 Nov 2026 10:00:00 GMT')),
    providerUserInfo: [{ providerId: 'google.com', rawId: 'g-1' }],
  })
})

it('writes every page of users, then exports Firestore into the same stamp', async () => {
  fetchMock
    .mockResolvedValueOnce(json({ name: 'projects/p/databases/(default)/operations/op1' }))
    .mockResolvedValueOnce(json({ done: true }))

  const result = await runOffsiteBackup({ bucket: 'b', projectId: 'p', now: new Date('2026-11-08T05:00:00Z'), sleep: noSleep })

  expect(file).toHaveBeenCalledWith('auth/2026-11-08T05-00-00Z.json.gz')
  const written = JSON.parse(gunzipSync(save.mock.calls[0][0]).toString())
  expect(written.users.map((u: { localId: string }) => u.localId)).toEqual(['a', 'b', 'c'])
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ outputUriPrefix: 'gs://b/firestore/2026-11-08T05-00-00Z' })
  expect(result.firestoreExport.state).toBe('done')
  expect(result.authUsers.count).toBe(3)
})

it('fails the run when the export fails', async () => {
  fetchMock
    .mockResolvedValueOnce(json({ name: 'op1' }))
    .mockResolvedValueOnce(json({ done: true, error: { code: 7, message: 'denied' } }))

  await expect(runOffsiteBackup({ bucket: 'b', projectId: 'p', sleep: noSleep })).rejects.toThrow('Firestore export failed')
  // The users were already safe.
  expect(save).toHaveBeenCalled()
})

it('fails the run when the export cannot start', async () => {
  fetchMock.mockResolvedValueOnce(json({ error: 'nope' }, false))
  await expect(runOffsiteBackup({ bucket: 'b', projectId: 'p', sleep: noSleep })).rejects.toThrow('Firestore 403')
})
