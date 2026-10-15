import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { parseManagerNudge } from '@/lib/manager/nudge';

const adminDb = getAdminDb();

/**
 * POST /api/user/manager-nudge — turn on (or change) the manager's reminder
 * mode. DELETE turns it off. See `src/lib/manager/nudge.ts`.
 *
 * Through the server rather than a client write so the settings the cron
 * trusts are validated once, here. Changing them clears `lastSentOn`, so a
 * schedule moved to later today still reminds today.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;

    const body = await request.json().catch(() => {
      // error-reporting: log-only — a malformed body is refused below.
      return null;
    });
    const nudge = parseManagerNudge(body);
    if (!nudge) return NextResponse.json({ error: 'Invalid reminder settings' }, { status: 400 });

    await adminDb
      .collection('users')
      .doc(auth.userId)
      .set({ uid: auth.userId, managerNudge: nudge, updatedAt: Timestamp.now() }, { merge: true });
    return NextResponse.json({ success: true, managerNudge: nudge });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.manager_nudge.save', { body: { error: 'Failed to save reminder' } });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    await adminDb
      .collection('users')
      .doc(auth.userId)
      .set({ managerNudge: FieldValue.delete(), updatedAt: Timestamp.now() }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.manager_nudge.delete', { body: { error: 'Failed to turn off reminder' } });
  }
}
