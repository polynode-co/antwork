import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/firebase-admin';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Threads account disconnect endpoint
 * Removes Threads connection from user's account
 */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await verifyIdToken(token);
    const userId = decodedToken.uid;

    const { accountId } = await request.json();

    if (!accountId) {
      return NextResponse.json(
        { error: 'Account ID is required' },
        { status: 400 }
      );
    }

    const db = getAdminDb();

    // Find the Threads social account
    const socialAccountQuery = await db.collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'threads')
      .where('accountId', '==', accountId)
      .limit(1)
      .get();

    if (socialAccountQuery.empty) {
      return NextResponse.json(
        { error: 'Threads account not found' },
        { status: 404 }
      );
    }

    const socialAccount = socialAccountQuery.docs[0];

    // Verify ownership
    if (socialAccount.data().ownerId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // Delete the social account
    await socialAccount.ref.delete();

    return NextResponse.json({
      success: true,
      message: 'Threads account disconnected successfully'
    });

  } catch (error) {
    console.error('Error disconnecting Threads account:', error);
    return NextResponse.json(
      { error: 'Failed to disconnect Threads account' },
      { status: 500 }
    );
  }
}