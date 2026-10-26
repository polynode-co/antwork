'use strict';

const { url } = require('./lib/api');

/**
 * API-key auth: `Authorization: Bearer ak_<keyId>_<secret>`
 * (src/lib/api-v1/authenticate.ts). The test is `GET /workspaces`: cheap, needs
 * only `read` (which every scope implies), and names the connection.
 */
const test = async (z) => {
  const response = await z.request({ url: url('/workspaces') });
  return response.data;
};

const connectionLabel = (z, bundle) => {
  const workspaces = (bundle.inputData && bundle.inputData.workspaces) || [];
  if (workspaces.length === 0) return 'Antwork';
  if (workspaces.length === 1) return workspaces[0].name;
  const names = workspaces.slice(0, 2).map((w) => w.name).join(', ');
  return workspaces.length > 2 ? `${names} +${workspaces.length - 2} more` : names;
};

module.exports = {
  type: 'custom',
  fields: [
    {
      key: 'api_key',
      label: 'API Key',
      required: true,
      type: 'password',
      helpText:
        'Create a key in Antwork: open your workspace, then **Settings > Developer > Manage API keys** ([docs](https://antwork.io/docs/api/keys)). ' +
        'Give it `write` to create drafts, `publish` to schedule or publish, and `media` to attach media URLs. It starts with `ak_`.',
    },
  ],
  test,
  connectionLabel,
};

/**
 * `beforeRequest`: the Bearer header, and `throwForThrottlingEarly: false` so a
 * 429 reaches `handleErrors`, which keeps the API's message (burst vs daily
 * limit) instead of core's generic "The server returned 429".
 */
module.exports.addBearer = (request, z, bundle) => {
  request.throwForThrottlingEarly = false;
  if (bundle.authData && bundle.authData.api_key) {
    request.headers = request.headers || {};
    request.headers.Authorization = `Bearer ${String(bundle.authData.api_key).trim()}`;
  }
  return request;
};
