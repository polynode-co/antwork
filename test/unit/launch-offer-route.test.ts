import { GET } from '@/app/api/billing/launch-offer/route'

/**
 * `GET /api/billing/launch-offer`: what a visitor's pricing page reads. The
 * discount and its end while the window is open, never the coupon; nothing
 * otherwise. Every value here is invented.
 */

const CONFIG = JSON.stringify({
  couponId: 'test-launch-coupon',
  percentOff: 35,
  startsAt: '2031-04-02T09:00:00Z',
  endsAt: '2031-04-05T09:00:00Z',
})

const HOLIDAY_OFF = process.env.HOLIDAY_OFFER

afterEach(() => {
  delete process.env.LAUNCH_OFFER
  process.env.HOLIDAY_OFFER = HOLIDAY_OFF
  jest.useRealTimers()
})

async function read(): Promise<unknown> {
  return (await GET().json()) as unknown
}

describe('GET /api/billing/launch-offer', () => {
  it('answers null without the setting', async () => {
    expect(await read()).toEqual({ launchOffer: null, holidayOffer: null })
  })

  it('answers the discount and its end inside the window, without the coupon', async () => {
    process.env.LAUNCH_OFFER = CONFIG
    jest.useFakeTimers({ now: Date.parse('2031-04-03T00:00:00Z') })
    const body = await read()
    expect(body).toEqual({ launchOffer: { percentOff: 35, endsAt: '2031-04-05T09:00:00.000Z' }, holidayOffer: null })
    expect(JSON.stringify(body)).not.toContain('test-launch-coupon')
  })

  it('answers null before and after the window', async () => {
    process.env.LAUNCH_OFFER = CONFIG
    jest.useFakeTimers({ now: Date.parse('2031-04-01T00:00:00Z') })
    expect(await read()).toEqual({ launchOffer: null, holidayOffer: null })
    jest.setSystemTime(Date.parse('2031-04-05T09:00:00Z'))
    expect(await read()).toEqual({ launchOffer: null, holidayOffer: null })
  })

  it('answers the holiday sale inside its window, without the coupon', async () => {
    process.env.HOLIDAY_OFFER = JSON.stringify({
      enabled: true,
      couponId: 'test-holiday-coupon',
      percentOff: 40,
      startsAt: '2031-12-20T00:00:00Z',
      endsAt: '2031-12-31T22:59:59Z',
    })
    jest.useFakeTimers({ now: Date.parse('2031-12-24T00:00:00Z') })
    const body = await read()
    expect(body).toEqual({ launchOffer: null, holidayOffer: { percentOff: 40, endsAt: '2031-12-31T22:59:59.000Z' } })
    expect(JSON.stringify(body)).not.toContain('test-holiday-coupon')
    jest.setSystemTime(Date.parse('2032-01-01T00:00:00Z'))
    expect(await read()).toEqual({ launchOffer: null, holidayOffer: null })
  })
})
