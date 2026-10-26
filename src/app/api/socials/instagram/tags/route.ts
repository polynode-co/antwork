import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { checkInstagramTag, recentInstagramTags } from '@/lib/platforms/instagram/tag-lookup';
import type { SocialAccount } from '@/types/database';
import { isWorkspaceMember } from '@/lib/workspace-access';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * GET /api/socials/instagram/tags?workspaceId=&accountId=[&username=]
 *
 * The composer's "Tag people" help (`src/lib/platforms/instagram/tag-lookup.ts`).
 * Without `username`: the handles this account tagged before.
 *   200: { suggestions: string[] }
 * With `username`: that exact handle looked up on Instagram.
 *   200: { check: { username, status: 'found', name, pictureUrl } | { username, status: 'unchecked' } }
 */
export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const searchParams = request.nextUrl.searchParams;
    const accountId = searchParams.get('accountId');
    const workspaceId = searchParams.get('workspaceId');
    const username = searchParams.get('username');
    if (!accountId || !workspaceId) {
      return NextResponse.json({ error: 'Missing accountId or workspaceId' }, { status: 400 });
    }

    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
    const data = accountDoc.data();
    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }
    if (data?.workspaceId !== workspaceId || !(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    if (data?.platform !== 'instagram') {
      return NextResponse.json({ error: 'Account is not an Instagram account' }, { status: 400 });
    }

    if (username === null) {
      return NextResponse.json({ suggestions: await recentInstagramTags(workspaceId, accountId) });
    }

    const account = {
      id: accountDoc.id,
      ...data,
      expiresAt: data?.expiresAt?.toDate?.() ?? data?.expiresAt,
    } as SocialAccount;
    return NextResponse.json({ check: await checkInstagramTag(account, username) });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.instagram.tags', {
      body: { error: 'Failed to load Instagram tags' },
    });
  }
}
