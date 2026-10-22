import type { EndpointSpec } from './types'

/** `src/app/api/v1/accounts/[accountId]/route.ts`. Plain data only: see `types.ts`. */

export const getAccount: EndpointSpec = {
  method: 'GET',
  path: '/accounts/{accountId}',
  summary: 'One account, the settings a post to it takes, and its Pinterest boards.',
  scope: 'read',
  docs: '/docs/api/get-account',
  params: [{ name: 'accountId', in: 'path', required: true, description: 'An account id from GET /accounts.', schema: { type: 'string' } }],
  responses: {
    '200': { description: 'The account.', schema: { $ref: 'AccountDetail' } },
  },
  codes: ['account_not_found'],
}
