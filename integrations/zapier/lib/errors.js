'use strict';

/**
 * Turns the API's error envelope `{ error: { type, code, message, param } }`
 * into errors a Zap user can act on. Codes are the stable part
 * (https://antwork.io/docs/api/errors); `message` is copy and may change.
 */

const SCOPE_HINT =
  'Create a key with that scope in Antwork (Settings > Developer > Manage API keys) and reconnect Antwork in Zapier.';

const HINTS = {
  insufficient_scope: SCOPE_HINT,
  subscription_inactive: 'Your Antwork subscription is inactive. Reactivate it under Billing.',
  tiktok_choices_needed:
    'TikTok audience and disclosure choices are made by you, per post, in Antwork. Open the post in Antwork, pick them, then publish or schedule from there.',
  tiktok_privacy_required: 'TikTok needs an audience chosen in Antwork before this post can go out.',
  media_required: 'This platform needs an image or video. Add a media URL to the draft first.',
  pinterest_board_required: 'Pinterest pins need a board. Pick one on the post in Antwork.',
  text_too_long: 'The text is over the platform limit. Shorten it before publishing.',
  token_invalid: 'The social account needs reconnecting in Antwork (Connections).',
  workspace_required: 'Pick a workspace: this Antwork account has more than one.',
  idempotency_in_flight: 'The same request is still running. Zapier will retry it.',
};

function describe(body, status) {
  const err = body && typeof body === 'object' && body.error && typeof body.error === 'object' ? body.error : null;
  if (!err) return { code: `http_${status}`, text: `Antwork answered HTTP ${status}.` };
  const code = err.code || `http_${status}`;
  let text = err.message || `Antwork answered HTTP ${status}.`;
  if (err.param) text += ` (field: ${err.param})`;
  if (HINTS[code]) text += ` ${HINTS[code]}`;
  if (err.settingsUrl) text += ` Open: ${err.settingsUrl}`;
  return { code, text };
}

function parseBody(response) {
  if (response.data !== undefined && response.data !== null && typeof response.data === 'object') return response.data;
  try {
    return JSON.parse(response.content);
  } catch (e) {
    return null;
  }
}

/** `afterResponse` middleware for every request this app makes. */
function handleErrors(response, z) {
  if (response.status < 400) return response;
  // A caller that set `skipThrowForStatus` (Find Post on 404) reads it itself.
  if (response.skipThrowForStatus) return response;

  const { code, text } = describe(parseBody(response), response.status);

  if (response.status === 429) {
    const retryAfter = parseInt(response.getHeader('retry-after'), 10);
    throw new z.errors.ThrottledError(text, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60);
  }
  if (response.status === 409 && code === 'idempotency_in_flight') {
    throw new z.errors.ThrottledError(text, 5);
  }
  if (response.status === 401) {
    throw new z.errors.ExpiredAuthError(
      `Antwork rejected the API key: ${text} Create a new key in Antwork (Settings > Developer > Manage API keys) and reconnect.`,
    );
  }
  throw new z.errors.Error(text, code, response.status);
}

/**
 * `POST /posts` answers 202 with one row per target; a refused target is a row,
 * not an HTTP error. One target per Zap step, so a refused row is the step's
 * failure.
 */
function assertAccepted(row, z) {
  if (!row) throw new z.errors.Error('Antwork returned no post for this request.', 'no_post', 502);
  if (row.status === 'accepted') return row;
  const code = row.reason || 'rejected';
  let text = row.message || `Antwork refused the post (${code}).`;
  if (HINTS[code]) text += ` ${HINTS[code]}`;
  throw new z.errors.Error(text, code, 400);
}

module.exports = { handleErrors, assertAccepted, describe };
