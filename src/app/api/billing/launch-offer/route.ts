import { activeLaunchOfferEnd, launchOffer } from '@/lib/billing/launch-offer'
import { activeHolidayOfferEnd, holidayOffer } from '@/lib/billing/holiday-offer'
import { billingOffNotFound } from '@/lib/billing/billing-off-route'

// The launch offer and the holiday sale while their windows are open, for a
// pricing page read by a visitor (`usePlanReader`); a signed-in reader gets
// them in their plans summary. The schedules are server configuration
// (`LAUNCH_OFFER`, `HOLIDAY_OFFER` over plans.json), so the browser asks here
// and the pages stay static. Never the coupon: it is applied at checkout.
export const dynamic = 'force-dynamic'

export function GET() {
  const off = billingOffNotFound()
  if (off) return off
  const offer = launchOffer()
  const endsAt = activeLaunchOfferEnd(Date.now(), offer)
  const holiday = holidayOffer()
  const holidayEnd = activeHolidayOfferEnd(Date.now(), holiday)
  return Response.json(
    {
      launchOffer: offer && endsAt !== null ? { percentOff: offer.percentOff, endsAt: new Date(endsAt).toISOString() } : null,
      holidayOffer:
        holiday && holidayEnd !== null ? { percentOff: holiday.percentOff, endsAt: new Date(holidayEnd).toISOString() } : null,
    },
    { headers: { 'Cache-Control': 'public, max-age=60' } },
  )
}
