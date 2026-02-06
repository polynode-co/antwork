import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { EmailService } from '@/services/email-service';
import { WorkspaceRole } from '@/types/database';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const workspaceId = params.workspaceId;

    // Verify authentication
    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    const invitingUserId = decodedToken.uid;

    // Parse request body
    const body = await req.json();
    const { invitedEmail, role } = body as { invitedEmail: string; role: WorkspaceRole };

    if (!invitedEmail || !role) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Validate role
    const validRoles: WorkspaceRole[] = ['owner', 'admin', 'member'];
    if (!validRoles.includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }

    // Get workspace details
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    if (!workspaceData) {
      return NextResponse.json({ error: 'Workspace data not found' }, { status: 404 });
    }
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Check if user has permission to invite (must be owner or admin)
    const invitingUserMember = workspaceData.memberDetails?.find(
      (m: { userId: string }) => m.userId === invitingUserId
    );
    
    if (!invitingUserMember || !['owner', 'admin'].includes(invitingUserMember.role)) {
      return NextResponse.json(
        { error: 'You do not have permission to invite members' },
        { status: 403 }
      );
    }

    // Check if user is already a member
    if (workspaceData.members?.includes(invitedEmail)) {
      return NextResponse.json(
        { error: 'User is already a member of this workspace' },
        { status: 400 }
      );
    }

    // Check if there's already a pending invitation
    const existingInvitations = await adminDb
      .collection('workspace_invitations')
      .where('workspaceId', '==', workspaceId)
      .where('invitedEmail', '==', invitedEmail.toLowerCase())
      .where('status', '==', 'pending')
      .get();

    if (!existingInvitations.empty) {
      return NextResponse.json(
        { error: 'An invitation has already been sent to this email' },
        { status: 400 }
      );
    }

    // Get inviting user details
    const invitingUserDoc = await adminDb.collection('users').doc(invitingUserId).get();
    const invitingUserData = invitingUserDoc.data();

    // Create invitation
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 days from now

    const invitationData = {
      workspaceId,
      workspaceName: workspaceData.name,
      invitedEmail: invitedEmail.toLowerCase(),
      invitedBy: invitingUserId,
      invitedByName: invitingUserData?.name || invitingUserData?.email || 'A team member',
      invitedByEmail: invitingUserData?.email || '',
      role,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      expiresAt,
    };

    const invitationRef = await adminDb.collection('workspace_invitations').add(invitationData);

    // Send invitation email
    const baseUrl = process.env.APP_URL || 'http://localhost:3000';
    await EmailService.sendWorkspaceInvitation({
      invitedEmail: invitedEmail.toLowerCase(),
      invitedByName: invitationData.invitedByName,
      workspaceName: workspaceData.name,
      role,
      invitationId: invitationRef.id,
      acceptUrl: `${baseUrl}/api/workspace/${workspaceId}/invitations/accept?id=${invitationRef.id}`,
      declineUrl: `${baseUrl}/api/workspace/${workspaceId}/invitations/decline?id=${invitationRef.id}`,
    });

    return NextResponse.json({
      success: true,
      invitationId: invitationRef.id,
      message: 'Invitation sent successfully',
    });
  } catch (error) {
    console.error('Error sending invitation:', error);
    return NextResponse.json(
      { error: 'Failed to send invitation' },
      { status: 500 }
    );
  }
}

