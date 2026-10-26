'use strict';

/** Shape shared by every post-returning operation (the API's `Post` / `PostDetail`). */

const sample = {
  object: 'post',
  id: 'post_123',
  workspaceId: 'ws_123',
  accountId: 'acc_123',
  platform: 'linkedin',
  campaignId: null,
  status: 'draft',
  text: 'We just shipped scheduled exports.',
  mediaUrls: [],
  scheduledFor: null,
  publishedAt: null,
  publishedUrl: null,
  platformPostId: null,
  error: null,
  createdAt: '2026-10-24T09:00:00.000Z',
  updatedAt: '2026-10-24T09:00:00.000Z',
  editUrl: 'https://antwork.io/en/workspace/ws_123/compose?postId=post_123',
};

const outputFields = [
  { key: 'id', label: 'Post ID' },
  { key: 'status', label: 'Status' },
  { key: 'platform', label: 'Platform' },
  { key: 'accountId', label: 'Account ID' },
  { key: 'workspaceId', label: 'Workspace ID' },
  { key: 'campaignId', label: 'Campaign ID' },
  { key: 'text', label: 'Text' },
  { key: 'mediaUrls[]', label: 'Media URLs' },
  { key: 'scheduledFor', label: 'Scheduled For', type: 'datetime' },
  { key: 'publishedAt', label: 'Published At', type: 'datetime' },
  { key: 'publishedUrl', label: 'Published URL' },
  { key: 'platformPostId', label: 'Platform Post ID' },
  { key: 'error__message', label: 'Error Message' },
  { key: 'createdAt', label: 'Created At', type: 'datetime' },
  { key: 'editUrl', label: 'Edit in Antwork URL' },
];

module.exports = { sample, outputFields };
