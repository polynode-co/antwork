'use strict';

const { url } = require('../lib/api');
const post = require('../lib/post');

const withoutEditUrl = ({ editUrl, ...rest }) => rest; // eslint-disable-line no-unused-vars

/**
 * Polls `GET /posts?status=published`. Without a workspace filter the API
 * orders that list by `createdAt` desc (src/lib/posts/list-posts.ts), not by
 * `publishedAt`, and has no `publishedAfter` filter or webhooks, so this reads
 * the newest 100 and sorts them here. Zapier dedupes on `id`.
 * Workspace/account filters are applied client-side: the API's
 * workspace-filtered list is ordered by `scheduledFor`, which a post published
 * "now" may not carry.
 */
const perform = async (z, bundle) => {
  const response = await z.request({
    url: url('/posts'),
    params: { status: 'published', limit: bundle.meta && bundle.meta.isLoadingSample ? 3 : 100 },
  });
  const { workspace_id: workspaceId, account_id: accountId } = bundle.inputData || {};
  const time = (p) => Date.parse(p.publishedAt || p.createdAt || 0) || 0;
  return (response.data.posts || [])
    .filter((p) => p.status === 'published')
    .filter((p) => !workspaceId || p.workspaceId === workspaceId)
    .filter((p) => !accountId || p.accountId === accountId)
    .sort((a, b) => time(b) - time(a));
};

module.exports = {
  key: 'new_published_post',
  noun: 'Published Post',
  display: {
    label: 'New Published Post',
    description: 'Triggers when a post goes live on a social account through Antwork.',
  },
  operation: {
    type: 'polling',
    inputFields: [
      {
        key: 'workspace_id',
        label: 'Workspace',
        required: false,
        dynamic: 'workspaces.id.name',
        altersDynamicFields: true,
        helpText: 'Leave empty for every workspace.',
      },
      {
        key: 'account_id',
        label: 'Social Account',
        required: false,
        dynamic: 'accounts.id.label',
        helpText: 'Leave empty for every account.',
      },
    ],
    perform,
    // `GET /posts` items are the list shape, which has no `editUrl` (only
    // `GET /posts/{id}` does). Zapier's validator rejects a sample with keys
    // the live poll never returns.
    sample: {
      ...withoutEditUrl(post.sample),
      status: 'published',
      publishedAt: '2026-10-24T09:05:00.000Z',
      publishedUrl: 'https://www.linkedin.com/feed/update/urn:li:share:123',
      platformPostId: 'urn:li:share:123',
    },
    outputFields: post.outputFields.filter((f) => f.key !== 'editUrl'),
  },
};
