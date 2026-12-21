/**
 * The subscription record maps every price this app sells, in every
 * environment, to a paid plan: the legacy `pro` prices, each plans price
 * (current and retired, extra-account included) and the per-account price. A
 * price missing from the lookup grants `pro` anyway but files an
 * `Unknown price ID` exception on every sync of that subscription.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

let mockEnvironment = 'dev'
jest.mock('@/lib/config', () => {
  const actual = jest.requireActual('@/lib/config')
  return { ...actual, getConfig: () => ({ ...actual.getConfig(), environment: mockEnvironment }) }
})

function readConfig(name: string, env: string): unknown {
  return JSON.parse(readFileSync(join(process.cwd(), `config/stripe/${name}.${env}.json`), 'utf8'))
}

/** Every `price_…` string anywhere in the file. */
function priceIdsIn(value: unknown): string[] {
  if (typeof value === 'string') return value.startsWith('price_') ? [value] : []
  if (Array.isArray(value)) return value.flatMap(priceIdsIn)
  if (value && typeof value === 'object') return Object.values(value).flatMap(priceIdsIn)
  return []
}

function loadService(env: string) {
  mockEnvironment = env
  let mod: typeof import('@/services/subscription-service') | undefined
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('@/services/subscription-service')
  })
  return mod!.SubscriptionService
}

describe.each(['dev', 'prd'])('price lookup in %s', (env) => {
  const service = loadService(env)

  const files = ['plans-price-ids', 'price-ids', 'usage-price-ids']
  for (const file of files) {
    // `xLinkCredits` is a one-off purchase, never a subscription's price.
    const entries = Object.entries(readConfig(file, env) as Record<string, unknown>)
    const ids = priceIdsIn(entries.filter(([key]) => key !== 'xLinkCredits').map(([, value]) => value))

    // usage-price-ids may hold nulls until provisioned; the other two never do.
    if (file !== 'usage-price-ids') {
      it(`${file}.${env}.json holds prices`, () => {
        expect(ids.length).toBeGreaterThan(0)
      })
    }

    if (ids.length > 0) {
      it.each(ids)(`${file}.${env}.json: %s maps to pro`, (priceId) => {
        expect(service.mapStripePriceToPlan(priceId)).toBe('pro')
      })
    }
  }

  it('still returns null for a price in none of the files', () => {
    expect(service.mapStripePriceToPlan('price_not_ours')).toBeNull()
  })
})
