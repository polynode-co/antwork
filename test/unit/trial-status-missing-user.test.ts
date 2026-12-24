/**
 * `/api/billing/trial-status` stamps the browser's time zone on the user it
 * reads. A signed-in user without a `users` document has nothing to stamp:
 * the route answers "no trial" and writes nothing.
 */

import { GET } from '@/app/api/billing/trial-status/route'

let user: Record<string, unknown> | undefined
const mockUpdate = jest.fn(async (_data: Record<string, unknown>) => {
  if (!user) throw new Error('5 NOT_FOUND: No document to update')
})

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({ data: () => user, createTime: undefined }),
        update: (data: Record<string, unknown>) => mockUpdate(data),
      }),
    }),
  }),
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: async () => ({ userId: 'u1' }) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: (error: unknown) => { throw error } }))

const read = () =>
  GET({ nextUrl: new URL('https://antwork.io/api/billing/trial-status?tz=Europe%2FMadrid') } as never)

beforeEach(() => mockUpdate.mockClear())

it('answers 200 with no trial, and writes nothing, when the user document does not exist', async () => {
  user = undefined
  const res = await read()
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ trial: null })
  expect(mockUpdate).not.toHaveBeenCalled()
})

it('still stamps a changed time zone on a user that exists', async () => {
  user = { timeZone: 'Europe/London' }
  expect((await read()).status).toBe(200)
  expect(mockUpdate).toHaveBeenCalledWith({ timeZone: 'Europe/Madrid' })
})
