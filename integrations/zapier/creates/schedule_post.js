'use strict';

const { url, idempotencyKey } = require('../lib/api');
const post = require('../lib/post');

const perform = async (z, bundle) => {
  const postId = String(bundle.inputData.post_id).trim();
  const body = { scheduledFor: new Date(bundle.inputData.scheduled_for).toISOString() };
  const response = await z.request({
    method: 'POST',
    url: url(`/posts/${encodeURIComponent(postId)}/schedule`),
    headers: { 'Idempotency-Key': idempotencyKey(bundle, `schedule-${postId}`, body) },
    body,
  });
  return response.data;
};

module.exports = {
  key: 'schedule_post',
  noun: 'Scheduled Post',
  display: {
    label: 'Schedule Post',
    description:
      'Schedules an existing Antwork post. It will go public on the social account at that time. Needs the `publish` scope.',
  },
  operation: {
    inputFields: [
      { key: 'post_id', label: 'Post ID', required: true, helpText: 'From Create Draft Post or Find Post.' },
      {
        key: 'scheduled_for',
        label: 'Publish At',
        type: 'datetime',
        required: true,
        helpText: 'In the future, at most 30 days ahead. The post goes public at this time.',
      },
    ],
    perform,
    sample: { ...post.sample, status: 'scheduled', scheduledFor: '2026-10-25T09:00:00.000Z', retried: false },
    outputFields: post.outputFields,
  },
};
