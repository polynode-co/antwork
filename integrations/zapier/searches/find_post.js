'use strict';

const { url } = require('../lib/api');
const post = require('../lib/post');

const perform = async (z, bundle) => {
  const postId = String(bundle.inputData.post_id).trim();
  const response = await z.request({
    url: url(`/posts/${encodeURIComponent(postId)}`),
    skipThrowForStatus: true,
  });
  if (response.status === 404) return [];
  response.throwForStatus();
  return [response.data];
};

module.exports = {
  key: 'find_post',
  noun: 'Post',
  display: {
    label: 'Find Post',
    description: 'Finds an Antwork post by its ID.',
  },
  operation: {
    inputFields: [{ key: 'post_id', label: 'Post ID', required: true }],
    perform,
    sample: post.sample,
    outputFields: post.outputFields,
  },
};
