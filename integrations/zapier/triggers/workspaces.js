'use strict';

const { url } = require('../lib/api');

const perform = async (z) => {
  const response = await z.request({ url: url('/workspaces') });
  return (response.data.workspaces || []).map((w) => ({ id: w.id, name: w.name }));
};

module.exports = {
  key: 'workspaces',
  noun: 'Workspace',
  display: {
    label: 'List Workspaces',
    description: 'Lists your Antwork workspaces (powers the Workspace dropdown).',
    hidden: true,
  },
  operation: {
    perform,
    sample: { id: 'ws_123', name: 'Acme' },
    outputFields: [
      { key: 'id', label: 'Workspace ID' },
      { key: 'name', label: 'Name' },
    ],
  },
};
