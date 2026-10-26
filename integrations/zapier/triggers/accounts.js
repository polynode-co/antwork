'use strict';

const { url, platformName } = require('../lib/api');

const toRow = (a) => ({
  id: a.id,
  label: `${platformName(a.platform)} · ${a.name}${a.handle ? ` (@${String(a.handle).replace(/^@/, '')})` : ''}`,
  platform: a.platform,
  name: a.name,
  handle: a.handle || null,
  workspaceId: a.workspaceId,
  active: a.active,
  tokenHealth: a.tokenHealth,
});

const perform = async (z, bundle) => {
  const params = {};
  const workspaceId = bundle.inputData && bundle.inputData.workspace_id;
  if (workspaceId) params.workspaceId = workspaceId;
  const response = await z.request({ url: url('/accounts'), params });
  return (response.data.accounts || []).filter((a) => a.active !== false).map(toRow);
};

module.exports = {
  key: 'accounts',
  noun: 'Social Account',
  display: {
    label: 'List Social Accounts',
    description: 'Lists connected social accounts (powers the Social Account dropdown).',
    hidden: true,
  },
  operation: {
    perform,
    sample: {
      id: 'acc_123',
      label: 'LinkedIn · Acme',
      platform: 'linkedin',
      name: 'Acme',
      handle: null,
      workspaceId: 'ws_123',
      active: true,
      tokenHealth: 'healthy',
    },
    outputFields: [
      { key: 'id', label: 'Account ID' },
      { key: 'label', label: 'Label' },
      { key: 'platform', label: 'Platform' },
      { key: 'name', label: 'Name' },
    ],
  },
};
