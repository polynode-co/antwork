import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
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
    const requestingUserId = decodedToken.uid;

    // Parse request body
    const body = await req.json();
    const { userId: targetUserId, role: newRole } = body as { userId: string; role: WorkspaceRole };

    if (!targetUserId || !newRole) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Validate role
    const validRoles: WorkspaceRole[] = ['owner', 'admin', 'member'];
    if (!validRoles.includes(newRole)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }

    // Get workspace
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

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

    // Check if requesting user has permission (must be owner or admin)
    const requestingUserMember = workspaceData.memberDetails?.find(
      (m: { userId: string }) => m.userId === requestingUserId
    );

    if (!requestingUserMember || !['owner', 'admin'].includes(requestingUserMember.role)) {
      return NextResponse.json(
        { error: 'You do not have permission to update member roles' },
        { status: 403 }
      );
    }

    // Cannot change the owner's role
    if (workspaceData.ownerId === targetUserId) {
      return NextResponse.json(
        { error: 'Cannot change the workspace owner\'s role' },
        { status: 400 }
      );
    }

    // Admins cannot promote to owner or modify other admins
    if (requestingUserMember.role === 'admin') {
      if (newRole === 'owner') {
        return NextResponse.json(
          { error: 'Admins cannot promote members to owner' },
          { status: 403 }
        );
      }

      const targetUserMember = workspaceData.memberDetails?.find(
        (m: { userId: string }) => m.userId === targetUserId
      );

      if (targetUserMember && targetUserMember.role === 'admin') {
        return NextResponse.json(
          { error: 'Admins cannot modify other admins\' roles' },
          { status: 403 }
        );
      }
    }

    // Update member's role in memberDetails
    const updatedMemberDetails = workspaceData.memberDetails?.map((m: {
      userId: string;
      role: string;
      addedAt: unknown;
      addedBy: string;
    }) => {
      if (m.userId === targetUserId) {
        return {
          ...m,
          role: newRole,
        };
      }
      return m;
    }) || [];

    // Update workspace
    await workspaceRef.update({
      memberDetails: updatedMemberDetails,
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      message: 'Member role updated successfully',
    });
  } catch (error) {
    console.error('Error updating member role:', error);
    return NextResponse.json(
      { error: 'Failed to update member role' },
      { status: 500 }
    );
  }
}

