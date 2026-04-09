import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

export async function DELETE(
  request: NextRequest,
  { params }: { params: { workspaceId: string; contactId: string } }
) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const { workspaceId, contactId } = params;

    await adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('contacts')
      .doc(contactId)
      .delete();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting contact:', error);
    return NextResponse.json({ error: 'Failed to delete contact' }, { status: 500 });
  }
}
