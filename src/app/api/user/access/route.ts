import { NextRequest, NextResponse } from 'next/server'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { accessFlagsFor } from '@/lib/access/user-access'

export const dynamic = 'force-dynamic'

/**
 * The signed-in user's access flags (`access/flags.ts`): the outcome of the
 * internal, tester and allowlist checks, never the lists (#2891). Read once
 * per sign-in by `auth-context.tsx`.
 */
export async function GET(request: NextRequest) {
  const auth = await verifyAuthOrRespond(request)
  if (auth instanceof NextResponse) return auth
  return NextResponse.json(
    accessFlagsFor({ uid: auth.userId, email: auth.decodedToken.email }),
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
}
