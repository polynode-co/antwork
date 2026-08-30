import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { buildMetricCells } from '@/lib/metrics/build-cells';
import { capabilityVariantFor } from '@/lib/metrics/capabilities';
import type { PlatformMetrics, ScheduledPost, SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/post-metrics
 *
 * One post's engagement, as `MetricCell`s.
 *
 * The interpretation has to happen here and nowhere else. `buildMetricCells`
 * is the single place a stored value becomes a displayable one — the guarantee
 * that no surface renders a fabricated zero holds precisely because there is
 * one implementation of it. The MCP post-card iframe cannot import it (the
 * agent image's Docker context is `agent-service/` alone, and the mcp-apps
 * stage narrows that to `app/mcp/apps/`), so the card gets cells rather than
 * raw counters and renders only what is already marked `measured`.
 *
 * Body: { postId: string }
 */
export async function POST(
  request: NextRequest,
  props: { params: Promise<{ workspaceId: string }> },
) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId } = await request.json();
    if (!postId) {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
    }

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const post = { id: postDoc.id, ...(postDoc.data() as Omit<ScheduledPost, 'id'>) };
    if (post.workspaceId !== params.workspaceId) {
      return NextResponse.json(
        { error: 'Post does not belong to this workspace' },
        { status: 403 },
      );
    }

    const platform = post.platform as string | undefined;
    if (!platform) {
      return NextResponse.json({ error: 'Post is not bound to a platform' }, { status: 400 });
    }

    const stored = post.platformMetrics?.[
      platform as keyof NonNullable<ScheduledPost['platformMetrics']>
    ] as PlatformMetrics | undefined;

    // The variant is what separates "X measured 0 impressions" from "this
    // token cannot see impressions", so it is derived the same way the
    // performance report derives it — from the account and from what the
    // read actually returned, not from configuration.
    let account: SocialAccount | undefined;
    if (post.accountId) {
      const accountDoc = await adminDb.collection('social_accounts').doc(post.accountId).get();
      if (accountDoc.exists) {
        account = { id: accountDoc.id, ...(accountDoc.data() as Omit<SocialAccount, 'id'>) };
      }
    }

    const variant = capabilityVariantFor(platform, account, {
      impressions: stored?.metrics?.impressions,
      reach: stored?.metrics?.reach,
      basis: stored?.basis,
    });

    return NextResponse.json({
      postId,
      platform,
      metrics: buildMetricCells(platform, stored, variant),
      fetchedAt: toIso(stored?.fetchedAt),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.post_metrics', {
      body: { error: 'Failed to read post metrics' },
      workspaceId: params.workspaceId,
    });
  }
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && 'toDate' in (value as object)) {
    return (value as { toDate(): Date }).toDate().toISOString();
  }
  return typeof value === 'string' ? value : null;
}
