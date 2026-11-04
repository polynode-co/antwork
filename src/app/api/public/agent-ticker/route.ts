import { NextResponse } from 'next/server'
import { getAgentTicker } from '@/lib/live/agent-ticker'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/agent-ticker — the landing's Agent Ticker, anonymous and
 * public (`src/lib/live/agent-ticker.ts`). 204 when there is nothing honest
 * to show, so the tapes simply do not render.
 */
export async function GET() {
  const snapshot = await getAgentTicker()
  if (!snapshot || (snapshot.agents.length === 0 && snapshot.trades.length === 0)) {
    return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'public, max-age=30' } })
  }
  return NextResponse.json(snapshot, {
    headers: { 'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60' },
  })
}
