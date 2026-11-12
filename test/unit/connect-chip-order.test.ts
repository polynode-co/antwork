import { CONNECT_CHIP_ORDER, PLATFORM_ORDER, byConnectOrder } from '@/components/socials/platform-brand'

/**
 * Connections shows a connect chip for every network, in a fixed order
 * (`CONNECT_CHIP_ORDER`). A network added to
 * `PLATFORM_ORDER` without a place here would still get a chip, at the end;
 * this keeps the constant complete so that never has to happen silently.
 */
describe('CONNECT_CHIP_ORDER', () => {
  it('names every network exactly once', () => {
    expect([...CONNECT_CHIP_ORDER].sort()).toEqual([...PLATFORM_ORDER].sort())
  })

  it('orders whatever subset the user is offered, unknown ones last', () => {
    expect(byConnectOrder(['slack', 'linkedin', 'instagram'])).toEqual(['instagram', 'linkedin', 'slack'])
  })
})
