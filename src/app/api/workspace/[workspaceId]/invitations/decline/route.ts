import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    const invitationId = searchParams.get('id');

    if (!invitationId) {
      return NextResponse.redirect(new URL('/?message=invalid_invitation', req.url));
    }

    // Get invitation
    const invitationDoc = await adminDb.collection('workspace_invitations').doc(invitationId).get();

    if (!invitationDoc.exists) {
      return NextResponse.redirect(new URL('/?message=invitation_not_found', req.url));
    }

    const invitation = invitationDoc.data()!;

    // Check if invitation is still pending
    if (invitation.status !== 'pending') {
      return NextResponse.redirect(
        new URL(`/?message=invitation_already_${invitation.status}`, req.url)
      );
    }

    // Update invitation status to declined
    const now = new Date();
    await invitationDoc.ref.update({
      status: 'declined',
      declinedAt: now,
      updatedAt: now,
    });

    return NextResponse.redirect(new URL('/?message=invitation_declined', req.url));
  } catch (error) {
    console.error('Error declining invitation:', error);
    return NextResponse.redirect(new URL('/?message=invitation_error', req.url));
  }
}

