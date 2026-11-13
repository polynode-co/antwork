import { NextRequest, NextResponse } from 'next/server'
import { isEmailAllowedHere } from '@/lib/access/user-access'

export const dynamic = 'force-dynamic'

/**
 * Whether an email may sign in here, asked before a magic link is sent (no
 * session exists yet). Only the dev project has an allowlist; prd answers yes
 * to every address without reading one. The list itself stays on the server
 * (#2891).
 */
export async function POST(request: NextRequest) {
  // error-reporting: log-only — an unreadable body is a 400 below, not a defect
  const body: unknown = await request.json().catch(() => null)
  const email = body && typeof body === 'object' ? (body as { email?: unknown }).email : undefined
  if (typeof email !== 'string' || email.length > 320) {
    return NextResponse.json({ error: 'email required' }, { status: 400 })
  }
  return NextResponse.json({ allowed: isEmailAllowedHere(email) }, { headers: { 'Cache-Control': 'no-store' } })
}
