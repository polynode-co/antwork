import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { findLinkedInCompany } from '@/lib/platforms/linkedin/companies';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/linkedin-company
 *
 * Called by the agent service (OIDC) when an MCP draft tags a LinkedIn
 * company, so the stored tag carries the page's URN and exact name. Same
 * lookup as the composer's (`findLinkedInCompany`).
 *
 * Body: { accountId: string, company: string }
 * 200: { company: { urn, name, vanityName } }
 * 4xx/502: { error: <code>, message, reconnect? }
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
    const { accountId, company } = await request.json();
    if (!accountId || typeof accountId !== 'string' || typeof company !== 'string') {
      return NextResponse.json({ error: 'accountId and company are required' }, { status: 400 });
    }

    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
    const data = accountDoc.data();
    if (!accountDoc.exists || data?.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Account not found in this workspace' }, { status: 404 });
    }
    if (data?.platform !== 'linkedin') {
      return NextResponse.json({ error: 'Account is not a LinkedIn account' }, { status: 400 });
    }

    const account = {
      id: accountDoc.id,
      ...data,
      expiresAt: data?.expiresAt?.toDate?.() ?? data?.expiresAt,
    } as SocialAccount;

    const answer = await findLinkedInCompany(account, company);
    if (answer.ok) return NextResponse.json({ company: answer.company });
    const { status, ...body } = answer;
    return NextResponse.json(body, { status });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.linkedin_company', {
      body: { error: 'Failed to look up the LinkedIn Page' },
    });
  }
}
