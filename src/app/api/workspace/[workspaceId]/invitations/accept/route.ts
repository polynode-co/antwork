import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    const invitationId = searchParams.get('id');

    if (!invitationId) {
      return NextResponse.redirect(new URL('/login?error=invalid_invitation', req.url));
    }

    // Get invitation
    const invitationDoc = await adminDb.collection('workspace_invitations').doc(invitationId).get();

    if (!invitationDoc.exists) {
      return NextResponse.redirect(new URL('/login?error=invitation_not_found', req.url));
    }

    const invitation = invitationDoc.data()!;

    // Check if invitation is still pending
    if (invitation.status !== 'pending') {
      return NextResponse.redirect(
        new URL(`/login?error=invitation_already_${invitation.status}`, req.url)
      );
    }

    // Check if invitation has expired
    const now = new Date();
    const expiresAt = invitation.expiresAt.toDate();
    if (now > expiresAt) {
      // Update invitation status to expired
      await invitationDoc.ref.update({
        status: 'expired',
        updatedAt: now,
      });
      return NextResponse.redirect(new URL('/login?error=invitation_expired', req.url));
    }

    // Store invitation ID in a cookie or session
    // Redirect to login with invitation context
    const redirectUrl = new URL('/login', req.url);
    redirectUrl.searchParams.set('invitation', invitationId);
    redirectUrl.searchParams.set('email', invitation.invitedEmail);
    
    return NextResponse.redirect(redirectUrl);
  } catch (error) {
    console.error('Error accepting invitation:', error);
    return NextResponse.redirect(new URL('/login?error=invitation_error', req.url));
  }
}

export async function POST(req: NextRequest) {
  try {
    // Verify authentication
    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    const decodedToken = await adminAuth.verifyIdToken(token);
    const userId = decodedToken.uid;
    const userEmail = decodedToken.email?.toLowerCase();

    const { invitationId } = await req.json();

    if (!invitationId) {
      return NextResponse.json(
        { error: 'Missing invitationId' },
        { status: 400 }
      );
    }

    // Get invitation
    const invitationDoc = await adminDb.collection('workspace_invitations').doc(invitationId).get();

    if (!invitationDoc.exists) {
      return NextResponse.json({ error: 'Invitation not found' }, { status: 404 });
    }

    const invitation = invitationDoc.data()!;

    // Verify the invitation is for this user
    if (invitation.invitedEmail !== userEmail) {
      return NextResponse.json(
        { error: 'This invitation is not for your email address' },
        { status: 403 }
      );
    }

    // Check if invitation is still pending
    if (invitation.status !== 'pending') {
      return NextResponse.json(
        { error: `Invitation has already been ${invitation.status}` },
        { status: 400 }
      );
    }

    // Check if invitation has expired
    const now = new Date();
    const expiresAt = invitation.expiresAt.toDate();
    if (now > expiresAt) {
      await invitationDoc.ref.update({
        status: 'expired',
        updatedAt: now,
      });
      return NextResponse.json({ error: 'Invitation has expired' }, { status: 400 });
    }

    // Get workspace
    const workspaceDoc = await adminDb.collection('workspaces').doc(invitation.workspaceId).get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data()!;
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Check if user is already a member
    if (workspaceData.members?.includes(userId)) {
      // Update invitation status to accepted
      await invitationDoc.ref.update({
        status: 'accepted',
        acceptedAt: now,
        updatedAt: now,
      });

      return NextResponse.json({
        success: true,
        message: 'You are already a member of this workspace',
        workspaceId: invitation.workspaceId,
      });
    }

    // Add user to workspace
    const memberDetails = workspaceData.memberDetails || [];
    memberDetails.push({
      userId,
      role: invitation.role,
      addedAt: now,
      addedBy: invitation.invitedBy,
    });

    await workspaceDoc.ref.update({
      members: [...(workspaceData.members || []), userId],
      memberDetails,
      updatedAt: now,
    });

    // Update invitation status to accepted
    await invitationDoc.ref.update({
      status: 'accepted',
      acceptedAt: now,
      updatedAt: now,
    });

    return NextResponse.json({
      success: true,
      message: 'Successfully joined workspace',
      workspaceId: invitation.workspaceId,
    });
  } catch (error) {
    console.error('Error accepting invitation:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

