import type { EndpointSpec } from './types'

/** `src/app/api/v1/platforms/route.ts`. Plain data only: see `types.ts`. */

export const listPlatforms: EndpointSpec = {
  method: 'GET',
  path: '/platforms',
  summary: 'Character limits, media rules, daily caps and per-post settings of every platform.',
  description: 'Static, from the rules the publishers enforce. Holds nothing about the caller.',
  scope: null,
  docs: '/docs/api/platforms',
  responses: {
    '200': { description: 'Every platform.', schema: { $ref: 'PlatformList' } },
  },
  codes: [],
}
