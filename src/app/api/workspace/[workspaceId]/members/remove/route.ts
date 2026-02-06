import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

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
    const { userId: memberToRemove } = body as { userId: string };

    if (!memberToRemove) {
      return NextResponse.json({ error: 'Missing userId' }, { status: 400 });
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
        { error: 'You do not have permission to remove members' },
        { status: 403 }
      );
    }

    // Cannot remove the owner
    if (workspaceData.ownerId === memberToRemove) {
      return NextResponse.json(
        { error: 'Cannot remove the workspace owner' },
        { status: 400 }
      );
    }

    // Admins cannot remove other admins or the owner
    if (requestingUserMember.role === 'admin') {
      const memberToRemoveDetails = workspaceData.memberDetails?.find(
        (m: { userId: string }) => m.userId === memberToRemove
      );

      if (memberToRemoveDetails && ['owner', 'admin'].includes(memberToRemoveDetails.role)) {
        return NextResponse.json(
          { error: 'Admins cannot remove other admins or the owner' },
          { status: 403 }
        );
      }
    }

    // Remove member from members array
    const updatedMembers = workspaceData.members?.filter((id: string) => id !== memberToRemove) || [];

    // Remove member from memberDetails
    const updatedMemberDetails = workspaceData.memberDetails?.filter(
      (m: { userId: string }) => m.userId !== memberToRemove
    ) || [];

    // Update workspace
    await workspaceRef.update({
      members: updatedMembers,
      memberDetails: updatedMemberDetails,
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      message: 'Member removed successfully',
    });
  } catch (error) {
    console.error('Error removing member:', error);
    return NextResponse.json(
      { error: 'Failed to remove member' },
      { status: 500 }
    );
  }
}

