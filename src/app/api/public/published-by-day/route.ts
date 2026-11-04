import { NextRequest, NextResponse } from 'next/server'
import { getPublishedByDay } from '@/lib/live/published-by-day'
import { isLiveRange } from '@/lib/live/published-by-day-types'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/published-by-day?days=7|30|90 — `/live`'s chart when the
 * visitor switches range (`src/lib/live/published-by-day.ts`). Counts only.
 * 204 when there is nothing honest to show.
 */
export async function GET(request: NextRequest) {
  const days = Number(request.nextUrl.searchParams.get('days') ?? 30)
  if (!isLiveRange(days)) return NextResponse.json({ error: 'days must be 7, 30 or 90' }, { status: 400 })
  const data = await getPublishedByDay(days)
  if (!data) return new NextResponse(null, { status: 204 })
  return NextResponse.json(data, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' } })
}
