'use strict';

const { url, idempotencyKey } = require('../lib/api');
const post = require('../lib/post');

const perform = async (z, bundle) => {
  const postId = String(bundle.inputData.post_id).trim();
  const response = await z.request({
    method: 'POST',
    url: url(`/posts/${encodeURIComponent(postId)}/publish`),
    // A publish of the same post is never wanted twice; a replay of this step
    // gets the first answer back (and a fresh call on a failed post is the
    // API's retry, under a new Zap run with a new key only if the input changed).
    headers: { 'Idempotency-Key': idempotencyKey(bundle, `publish-${postId}`, {}) },
    body: {},
  });
  return response.data;
};

module.exports = {
  key: 'publish_post',
  noun: 'Published Post',
  display: {
    label: 'Publish Post Now (Goes Public)',
    description:
      'Publishes an existing Antwork post to its social account immediately. This is public and cannot be undone from Zapier. Needs the `publish` scope.',
  },
  operation: {
    inputFields: [
      {
        key: 'post_id',
        label: 'Post ID',
        required: true,
        helpText: 'From Create Draft Post or Find Post. **This post goes public on the social account right away.**',
      },
    ],
    perform,
    sample: { ...post.sample, status: 'scheduled', retried: false },
    outputFields: post.outputFields,
  },
};
