import { getAdminDb } from '@/lib/firebase-admin';
import { dailyDelta, OPTIONAL_METRIC_FIELDS } from '@/lib/metrics/daily-delta';
import { CUMULATIVE_METRIC_FIELDS } from '@/lib/platforms/common/metrics-fetch';
import type { PostMetrics } from '@/types/database';
import { millisOf } from './stamp';

type Json = Record<string, unknown>;

/** The YouTube part of one day of `daily_metrics`. */
export interface YouTubeRollupRow {
  metrics: Record<string, number>;
  basis: string;
  degraded: string[];
  rebased: string[];
}

const NEW_POST_MS = 48 * 60 * 60 * 1000;
const REQUIRED_FIELDS = ['likes', 'comments', 'shares', 'impressions'] as const;

function metricsOf(row: Json): PostMetrics {
  const kept = CUMULATIVE_METRIC_FIELDS.filter((field) => typeof row[field] === 'number').map((field) => [field, row[field]]);
  return Object.fromEntries(kept) as unknown as PostMetrics;
}

const union = (stored: string[], more: unknown): string[] =>
  Array.isArray(more) ? [...new Set([...stored, ...more.map(String)])].sort() : stored;

/**
 * The YouTube row of every day, added up again from these channels' own
 * readings (`post_metric_snapshots`) by the rules of `cron/daily-rollup`: each
 * reading counts for what it adds to the post's previous one, and a post's
 * first reading counts whole only when the post was new that day.
 *
 * A reading that names no account counts for the account of its post, and is
 * left out when that is unknown: it could be the deleted channel's.
 */
export async function youtubeRowsByDay(workspaceId: string, channelIds: ReadonlySet<string>): Promise<Map<string, YouTubeRollupRow>> {
  const days = new Map<string, YouTubeRollupRow>();
  if (channelIds.size === 0) return days;
  const db = getAdminDb();
  const [readings, posts] = await Promise.all([
    db
      .collection('post_metric_snapshots')
      .where('workspaceId', '==', workspaceId)
      .where('platform', '==', 'youtube')
      .select('postId', 'accountId', 'date', 'isBoundPlatform', 'reachBasis', 'degradedFields', 'rebasedFields', ...CUMULATIVE_METRIC_FIELDS)
      .get(),
    db.collection('posts').where('workspaceId', '==', workspaceId).select('accountId', 'publishedAt').get(),
  ]);
  const postById = new Map(posts.docs.map((doc) => [doc.id, doc.data() as Json]));

  const byPost = new Map<string, Json[]>();
  for (const doc of readings.docs) {
    const row = doc.data() as Json;
    const postId = String(row.postId ?? '');
    const accountId = row.accountId ?? postById.get(postId)?.accountId;
    if (!postId || typeof row.date !== 'string' || !channelIds.has(String(accountId ?? ''))) continue;
    const rows = byPost.get(postId);
    if (rows) rows.push(row);
    else byPost.set(postId, [row]);
  }

  for (const [postId, rows] of byPost) {
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const publishedAt = millisOf(postById.get(postId)?.publishedAt);
    rows.forEach((row, i) => {
      // Kept as history, never counted.
      if (row.isBoundPlatform === false) return;
      const date = String(row.date);
      if (i === 0 && (publishedAt === null || Date.parse(`${date}T00:00:00Z`) - publishedAt >= NEW_POST_MS)) return;

      const rebased = new Set(union([], row.rebasedFields));
      const delta = dailyDelta(metricsOf(row), i === 0 ? undefined : metricsOf(rows[i - 1]), rebased);
      const day = days.get(date) ?? { metrics: { likes: 0, comments: 0, shares: 0, impressions: 0 }, basis: '', degraded: [], rebased: [] };
      for (const field of [...REQUIRED_FIELDS, ...OPTIONAL_METRIC_FIELDS]) {
        const added = delta[field];
        if (added != null) day.metrics[field] = (day.metrics[field] ?? 0) + added;
      }
      day.basis = String(row.reachBasis || 'impressions');
      day.degraded = union(day.degraded, row.degradedFields);
      day.rebased = union(day.rebased, row.rebasedFields);
      days.set(date, day);
    });
  }
  return days;
}
