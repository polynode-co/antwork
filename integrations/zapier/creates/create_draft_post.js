'use strict';

const { url, idempotencyKey } = require('../lib/api');
const { assertAccepted } = require('../lib/errors');
const post = require('../lib/post');

/**
 * One draft, for one account on one platform. Never publishes: `draft: true`
 * is always sent, because `POST /posts` without it publishes immediately.
 * A time here only proposes one (stored on the draft); the Schedule Post
 * action is what commits it.
 */

const toList = (value) => {
  if (value === undefined || value === null || value === '') return [];
  const items = Array.isArray(value) ? value : String(value).split(/[\n,]/);
  return items.map((s) => String(s).trim()).filter(Boolean);
};

// Media URLs on a post must be Antwork-hosted or library ids, so a public link
// goes through `POST /media` (server fetches it into the library) first.
const importMedia = async (z, bundle, workspaceId, mediaUrl) => {
  const body = { url: mediaUrl, workspaceId };
  const response = await z.request({
    method: 'POST',
    url: url('/media'),
    headers: { 'Idempotency-Key': idempotencyKey(bundle, 'media', body) },
    body,
  });
  return response.data.id;
};

const perform = async (z, bundle) => {
  const { workspace_id: workspaceId, account_id: accountId, text, proposed_time: proposedTime } = bundle.inputData;
  const mediaUrls = toList(bundle.inputData.media_urls);

  const media = [];
  for (const mediaUrl of mediaUrls) {
    media.push(await importMedia(z, bundle, workspaceId, mediaUrl));
  }

  const body = {
    accounts: [accountId],
    text: text || '',
    draft: true,
    workspaceId,
    ...(media.length ? { media } : {}),
    ...(proposedTime ? { scheduledFor: new Date(proposedTime).toISOString() } : {}),
  };

  const response = await z.request({
    method: 'POST',
    url: url('/posts'),
    headers: { 'Idempotency-Key': idempotencyKey(bundle, 'draft', body) },
    body,
  });

  const row = assertAccepted((response.data.posts || [])[0], z);
  return {
    ...row,
    campaignId: response.data.campaignId || null,
    status: 'draft',
    text: body.text,
    mediaReady: row.readiness ? !row.readiness.mediaRequired : null,
    publishBlocker: row.readiness ? row.readiness.publishBlocker : null,
  };
};

module.exports = {
  key: 'create_draft_post',
  noun: 'Draft Post',
  display: {
    label: 'Create Draft Post',
    description:
      'Saves a draft for one social account. Nothing is published: use Schedule Post or Publish Post to send it.',
  },
  operation: {
    inputFields: [
      {
        key: 'workspace_id',
        label: 'Workspace',
        required: true,
        dynamic: 'workspaces.id.name',
        altersDynamicFields: true,
      },
      {
        key: 'account_id',
        label: 'Social Account',
        required: true,
        dynamic: 'accounts.id.label',
        helpText:
          'One account per draft. For several accounts, add one step per account, each with copy written for that platform.',
      },
      {
        key: 'text',
        label: 'Text',
        type: 'text',
        required: true,
        helpText: 'Platform limits apply at publish time (X 280, Bluesky 300, Threads 500, LinkedIn 3000...).',
      },
      {
        key: 'media_urls',
        label: 'Media URLs',
        list: true,
        required: false,
        helpText:
          'Public links to images, videos or PDFs. Antwork downloads each into the media library (needs the `media` scope). ' +
          'Instagram and Pinterest need an image or video; TikTok and YouTube need a video.',
      },
      {
        key: 'proposed_time',
        label: 'Proposed Time',
        type: 'datetime',
        required: false,
        helpText: 'Only proposes a time on the draft. It does not schedule anything; use Schedule Post for that.',
      },
    ],
    perform,
    sample: {
      object: 'post_result',
      id: 'post_123',
      accountId: 'acc_123',
      platform: 'linkedin',
      status: 'draft',
      reason: null,
      message: null,
      readiness: {
        characterCount: 34,
        characterLimit: 3000,
        overLimit: false,
        mediaRequired: false,
        settingsRequired: false,
        publishBlocker: null,
      },
      editUrl: post.sample.editUrl,
      settingsUrl: `${post.sample.editUrl}&focus=settings`,
      campaignId: null,
      text: post.sample.text,
      mediaReady: true,
      publishBlocker: null,
    },
    outputFields: [
      { key: 'id', label: 'Post ID' },
      { key: 'accountId', label: 'Account ID' },
      { key: 'platform', label: 'Platform' },
      { key: 'status', label: 'Status' },
      { key: 'editUrl', label: 'Edit in Antwork URL' },
      { key: 'publishBlocker', label: 'Publish Blocker' },
      { key: 'readiness__overLimit', label: 'Over Character Limit', type: 'boolean' },
      { key: 'readiness__mediaRequired', label: 'Media Required', type: 'boolean' },
    ],
  },
};

