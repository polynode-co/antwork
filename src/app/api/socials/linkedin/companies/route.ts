import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { findLinkedInCompany } from '@/lib/platforms/linkedin/companies';
import type { SocialAccount } from '@/types/database';
import { isWorkspaceMember } from '@/lib/workspace-access';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * GET /api/socials/linkedin/companies?workspaceId=&accountId=&q=
 *
 * The composer's "tag a company" lookup: `q` is a LinkedIn Page URL or vanity
 * name, looked up with the user's LinkedIn account's token.
 * 200: { company: { urn, name, vanityName } }
 * 4xx/502: { error: <code>, message, reconnect? }
 */
export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const searchParams = request.nextUrl.searchParams;
    const accountId = searchParams.get('accountId');
    const workspaceId = searchParams.get('workspaceId');
    const q = searchParams.get('q') ?? '';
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
    if (data?.platform !== 'linkedin') {
      return NextResponse.json({ error: 'Account is not a LinkedIn account' }, { status: 400 });
    }

    const account = {
      id: accountDoc.id,
      ...data,
      expiresAt: data?.expiresAt?.toDate?.() ?? data?.expiresAt,
    } as SocialAccount;

    const answer = await findLinkedInCompany(account, q);
    if (answer.ok) return NextResponse.json({ company: answer.company });
    const { status, ...body } = answer;
    return NextResponse.json(body, { status });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.linkedin.companies', {
      body: { error: 'Failed to look up the LinkedIn Page' },
    });
  }
}
