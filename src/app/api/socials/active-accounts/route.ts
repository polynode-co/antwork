import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { activeAccountChoice, chooseActiveAccounts, ChooseActiveRefusal } from '@/lib/billing/choose-active-accounts';

export const dynamic = 'force-dynamic';

/**
 * GET  /api/socials/active-accounts
 * POST /api/socials/active-accounts  { keep: string[] }
 *
 * The signed-in owner's accounts, active and paused above the plan's limit,
 * and the choice of which stay active (`choose-active-accounts.ts`). Only the
 * caller's own accounts: a workspace member owns none and chooses nothing.
 *
 * GET 200:  { limit, accounts: [{ id, platform, accountName, accountHandle, profileImageUrl, workspaceId, active }] }
 * POST 200: { paused, restored, postsHeld, postsRestored }
 * POST 400/409: { error: code, message, limit }
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    return NextResponse.json(await activeAccountChoice(userId));
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.active_accounts.get', {
      body: { error: 'Could not load your accounts.' },
      distinctId: userId,
    });
  }
}

export async function POST(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const body = (await request.json().catch(() => {
      // error-reporting: log-only — an unreadable body is refused below as invalid_arguments.
      return null;
    })) as { keep?: unknown } | null;
    const keep = body?.keep;
    if (!Array.isArray(keep) || keep.some((id) => typeof id !== 'string')) {
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'keep must be a list of account ids.' },
        { status: 400 }
      );
    }
    return NextResponse.json(await chooseActiveAccounts(userId, keep as string[]));
  } catch (error) {
    if (error instanceof ChooseActiveRefusal) {
      // error-reporting: log-only — a refused choice is the answer, with its code.
      return NextResponse.json(
        { error: error.code, message: error.message, limit: error.limit },
        { status: error.code === 'no_account_limit' ? 409 : 400 }
      );
    }
    return serverErrorResponse(error, 'api.socials.active_accounts.post', {
      body: { error: 'Could not change which accounts are active.' },
      distinctId: userId,
    });
  }
}
