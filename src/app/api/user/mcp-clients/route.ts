import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { userId } = authResult;

    // Query oauth_clients where this user was the last active user
    const snapshot = await adminDb
      .collection('oauth_clients')
      .where('last_active_user_id', '==', userId)
      .get();

    const clients = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        clientId: doc.id,
        clientName: data.client_name || 'Unknown Client',
        createdAt: data.created_at?.toDate?.()?.toISOString() || null,
        lastActiveAt: data.last_active_at?.toDate?.()?.toISOString() || null,
      };
    });

    // Sort by last active (most recent first)
    clients.sort((a, b) => {
      if (!a.lastActiveAt) return 1;
      if (!b.lastActiveAt) return -1;
      return new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime();
    });

    return NextResponse.json({ clients });
  } catch (error) {
    console.error('Error fetching MCP clients:', error);
    return NextResponse.json(
      { error: 'Failed to fetch connected AI agents' },
      { status: 500 }
    );
  }
}
