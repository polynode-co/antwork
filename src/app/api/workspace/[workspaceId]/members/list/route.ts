import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

export async function GET(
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
    const userId = decodedToken.uid;

    // Get workspace
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    if (!workspaceData) {
      return NextResponse.json({ error: 'Workspace data not found' }, { status: 404 });
    }

    // Check if user is a member of the workspace
    if (!workspaceData.members?.includes(userId)) {
      return NextResponse.json(
        { error: 'You do not have access to this workspace' },
        { status: 403 }
      );
    }

    // Get user details for all members
    const memberDetails = await Promise.all(
      (workspaceData.memberDetails || []).map(async (member: {
        userId: string;
        role: string;
        addedAt: unknown;
        addedBy: string;
      }) => {
        const userDoc = await adminDb.collection('users').doc(member.userId).get();
        const userData = userDoc.data();

        return {
          userId: member.userId,
          email: userData?.email || '',
          displayName: userData?.name || userData?.email || 'Unknown User',
          photoURL: userData?.photoURL || null,
          role: member.role,
          addedAt: member.addedAt,
          addedBy: member.addedBy,
        };
      })
    );

    return NextResponse.json({ members: memberDetails });
  } catch (error) {
    console.error('Error listing members:', error);
    return NextResponse.json(
      { error: 'Failed to list members' },
      { status: 500 }
    );
  }
}

