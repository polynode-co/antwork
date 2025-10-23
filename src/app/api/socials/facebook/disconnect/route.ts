import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const { userId, accountId } = await request.json();

    if (!userId || !accountId) {
      return NextResponse.json(
        { error: 'Missing userId or accountId' },
        { status: 400 }
      );
    }

    // Find and delete the Facebook page account
    const socialAccountQuery = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('accountType', '==', 'page')
      .where('accountId', '==', accountId)
      .limit(1)
      .get();

    if (socialAccountQuery.empty) {
      return NextResponse.json(
        { error: 'Social account not found' },
        { status: 404 }
      );
    }

    const socialAccount = socialAccountQuery.docs[0];
    const accountData = socialAccount.data();

    // Delete the social account
    await socialAccount.ref.delete();

    // Check if there are any remaining Facebook pages for this user
    if (accountData.workspaceId) {
      const remainingPagesQuery = await adminDb
        .collection('social_accounts')
        .where('ownerId', '==', userId)
        .where('platform', '==', 'facebook')
        .where('accountType', '==', 'page')
        .where('isActive', '==', true)
        .get();

      // Only mark Facebook as disconnected if no pages remain
      if (remainingPagesQuery.empty) {
        await adminDb.collection('workspaces').doc(accountData.workspaceId).update({
          'settings.socialMediaConnections.facebook': false,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error disconnecting Facebook account:', error);
    return NextResponse.json(
      { error: 'Failed to disconnect Facebook account' },
      { status: 500 }
    );
  }
}
