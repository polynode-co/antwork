'use strict';

const crypto = require('crypto');

/**
 * The documented base URL of the public REST API (`servers[0]` in
 * public/openapi.json). `ANTWORK_API_BASE` exists only so the integration can
 * be pointed at the dev stack while testing; production Zaps never set it.
 */
const API_BASE = (process.env.ANTWORK_API_BASE || 'https://antwork.io/api/v1').replace(/\/+$/, '');

const url = (path) => `${API_BASE}${path}`;

const PLATFORM_NAMES = {
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
  bluesky: 'Bluesky',
  discord: 'Discord',
  mastodon: 'Mastodon',
  telegram: 'Telegram',
  google_business: 'Google Business Profile',
};

const platformName = (id) =>
  PLATFORM_NAMES[id] || (id ? String(id).charAt(0).toUpperCase() + String(id).slice(1) : 'Unknown');

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/**
 * An `Idempotency-Key` for a mutating call.
 *
 * Deterministic on purpose: Zapier replays a step (manual "replay", a held
 * task released, a retried run) with the same Zap and the same inputs, and the
 * API keeps a key for 24h, so a replay gets the first answer back instead of a
 * second draft or a second publish. The flip side is stated in the README: the
 * same Zap sending byte-identical input twice inside 24h makes one post.
 */
function idempotencyKey(bundle, action, body) {
  const zapId = (bundle.meta && bundle.meta.zap && bundle.meta.zap.id) || 'nozap';
  const hash = crypto.createHash('sha256').update(`${zapId}:${action}:${canonical(body)}`).digest('hex');
  return `zapier-${action}-${hash.slice(0, 48)}`;
}

module.exports = { API_BASE, url, platformName, idempotencyKey };
