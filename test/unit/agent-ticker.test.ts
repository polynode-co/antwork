/**
 * The landing's Agent Ticker turns PostHog rows into an anonymous snapshot:
 * known agents only, a city only where enough people are, a % change only
 * when both days are big enough, and bursts folded into one trade.
 */
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { percentChange, toAgents, toTrades } from '@/lib/live/agent-ticker'

describe('toAgents', () => {
  it('maps surfaces to MCP clients, merges Claude web and mobile, drops unknown and idle ones, sorts by posts', () => {
    const agents = toAgents([
      ['claude_web', 150, 60],
      ['claude_mobile', 29, 4],
      ['claude_code', 196, 77],
      ['other', 500, 400],
      ['codex', 0, 3],
    ])
    expect(agents.map((a) => [a.id, a.name, a.posts])).toEqual([
      ['claude-code', 'Claude Code', 196],
      ['claude-desktop', 'Claude', 179],
    ])
    expect(agents[0].logo).toMatch(/^\//)
  })
})

describe('percentChange', () => {
  it('is hidden when either day is small, rounded to one decimal otherwise', () => {
    expect(percentChange(37, 6)).toBeNull()
    expect(percentChange(19, 100)).toBeNull()
    expect(percentChange(196, 77)).toBe(154.5)
    expect(percentChange(40, 50)).toBe(-20)
  })
})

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
