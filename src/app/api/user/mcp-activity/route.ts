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

    const snapshot = await adminDb
      .collection('mcp_tool_calls')
      .where('userId', '==', userId)
      .orderBy('calledAt', 'desc')
      .limit(50)
      .get();

    const activity = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        clientName: data.clientName || 'Unknown',
        toolName: data.toolName || 'unknown',
        calledAt: data.calledAt?.toDate?.()?.toISOString() || null,
      };
    });

    return NextResponse.json({ activity });
  } catch (error) {
    console.error('Error fetching MCP activity:', error);
    return NextResponse.json(
      { error: 'Failed to fetch MCP activity' },
      { status: 500 }
    );
  }
}
