/**
 * The landing's live ticker turns PostHog rows into an anonymous snapshot:
 * known agents only, a city only where enough people are, and bursts folded
 * into one trade.
 */
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { toTrades } from '@/lib/live/agent-ticker'

describe('toTrades', () => {
  const t = (s: number) => new Date(Date.UTC(2026, 10, 4, 12, 0, s)).toISOString()

  it('shows a city only when it is in the busy set, else the country', () => {
    const trades = toTrades(
      [
        [t(50), 'chatgpt', 'schedule_post', ['instagram'], 1, 'Montevideo', 'Uruguay'],
        [t(0), 'claude_code', 'create_post', ['x'], 1, 'Tinytown', 'Spain'],
      ],
      new Set(['Montevideo']),
    )
    expect(trades.map((x) => x.place)).toEqual(['Montevideo', 'Spain'])
    expect(trades[0].action).toBe('scheduled')
    expect(trades[0].networks[0].id).toBe('instagram')
  })

  it('folds a burst of one agent, action and place into one trade', () => {
    const trades = toTrades(
      [
        [t(59), 'chatgpt', 'schedule_post', ['facebook', 'instagram'], 2, 'Montevideo', 'Uruguay'],
        [t(55), 'chatgpt', 'schedule_post', ['facebook', 'instagram'], 2, 'Montevideo', 'Uruguay'],
        [t(50), 'chatgpt', 'schedule_post', ['linkedin'], 1, 'Montevideo', 'Uruguay'],
        [t(10), 'chatgpt', 'create_post', ['facebook'], 2, 'Montevideo', 'Uruguay'],
      ],
      new Set(['Montevideo']),
    )
    expect(trades).toHaveLength(2)
    expect(trades[0]).toMatchObject({ action: 'scheduled', posts: 5 })
    expect(trades[0].networks.map((n) => n.id)).toEqual(['facebook', 'instagram', 'linkedin'])
  })

  it('never carries anything but agent, action, count, networks, place and time', () => {
    const [trade] = toTrades([[t(1), 'codex', 'publish_post', ['bluesky'], 1, null, 'Brazil']], new Set())
    expect(Object.keys(trade).sort()).toEqual(['action', 'agent', 'at', 'networks', 'place', 'posts'])
    expect(toTrades([[t(1), 'other', 'publish_post', ['x'], 1, null, 'Brazil']], new Set())).toEqual([])
  })
})
