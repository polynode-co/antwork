import { activeLaunchOfferEnd, launchOffer } from '@/lib/billing/launch-offer'

// The launch offer while its window is open, for a pricing page read by a
// visitor (`usePlanReader`); a signed-in reader gets it in their plans summary.
// The schedule is server configuration (`LAUNCH_OFFER`), so the browser asks
// here and the pages stay static. Never the coupon: it is applied at checkout.
export const dynamic = 'force-dynamic'

export function GET() {
  const offer = launchOffer()
  const endsAt = activeLaunchOfferEnd(Date.now(), offer)
  return Response.json(
    { launchOffer: offer && endsAt !== null ? { percentOff: offer.percentOff, endsAt: new Date(endsAt).toISOString() } : null },
    { headers: { 'Cache-Control': 'public, max-age=60' } },
  )
}
