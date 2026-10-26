import type { EndpointSpec } from './types'

/** `src/app/api/v1/accounts/route.ts`. Plain data only: see `types.ts`. */

export const listAccounts: EndpointSpec = {
  method: 'GET',
  path: '/accounts',
  summary: 'Connected accounts, their ids and their token health.',
  scope: 'read',
  docs: '/docs/api/list-accounts',
  params: [
    { name: 'workspaceId', in: 'query', description: 'Only accounts in this workspace.', schema: { type: 'string' } },
    { name: 'platform', in: 'query', description: 'Only accounts on this platform.', schema: { type: 'string' } },
  ],
  responses: {
    '200': { description: 'Every connected account.', schema: { $ref: 'AccountList' } },
  },
  codes: [],
}
