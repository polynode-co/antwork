import { notificationPanelState } from '@/lib/notification-settings'

const ALL_ON = { marketing: true, publish_failed: true, connection_expiring: true, approval_decided: true }

describe('notificationPanelState', () => {
  it('maps a 200 to ready, with only an explicit false off', () => {
    expect(
      notificationPanelState(200, {
        preferences: { marketing: false, publish_failed: true },
      })
    ).toEqual({
      status: 'ready',
      values: { marketing: false, publish_failed: true, connection_expiring: true, approval_decided: true },
    })
  })

  it('shows every switch on and says why when the env has no key', () => {
    expect(notificationPanelState(503, { code: 'notifications_unconfigured' })).toEqual({
      status: 'unavailable',
      values: ALL_ON,
      note: 'unconfigured',
    })
  })

  it.each([
    [502, { code: 'notifications_upstream_failed' }],
    [500, {}],
    [200, null],
    [200, { preferences: 'nope' }],
    [0, null],
  ])('treats %s %j as a load error, all on', (status, body) => {
    expect(notificationPanelState(status, body)).toEqual({
      status: 'unavailable',
      values: ALL_ON,
      note: 'error',
    })
  })
})
