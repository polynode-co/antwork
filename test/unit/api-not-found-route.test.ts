/**
 * An `/api/...` path with no route answers a JSON 404 from `api/[...path]`,
 * instead of falling into the `[locale]` page tree with `api` as the locale.
 */

import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/[...path]/route'

describe('unknown /api path', () => {
  it('answers a flat JSON 404 outside /api/v1', async () => {
    const res = await GET(new NextRequest('https://app.test/api/pricing'))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found' })
  })

  it('answers the v1 error envelope under /api/v1', async () => {
    const res = await POST(new NextRequest('https://app.test/api/v1/nothing-here', { method: 'POST' }))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toMatchObject({ type: 'invalid_request_error', code: 'not_found' })
  })
})
