import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/firebase-admin';
import { getAdminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

export interface AICreditUsageRecord {
  id: string;
  userId: string;
  workspaceId?: string;
  workspaceName?: string;
  operation?: string;
  campaignId?: string;
  postId?: string;
  creditsUsed: number;
  tokenUsage?: {
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  createdAt: Date;
  [key: string]: unknown;
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    const decodedToken = await verifyIdToken(token);
    
    if (!decodedToken) {
      return NextResponse.json(
        { error: 'Invalid token' },
        { status: 401 }
      );
    }

    const userId = decodedToken.uid;
    const adminDb = getAdminDb();

    // Get query parameters
    const searchParams = request.nextUrl.searchParams;
    const limit = parseInt(searchParams.get('limit') || '50', 10);
    const limitClamped = Math.min(Math.max(limit, 1), 100); // Clamp between 1 and 100

    // Fetch AI credit usage history
    const usageSnapshot = await adminDb
      .collection('ai_credit_usage')
      .where('userId', '==', userId)
      .orderBy('createdAt', 'desc')
      .limit(limitClamped)
      .get();

    // Fetch workspace names for records that have workspaceId
    const workspaceIds = new Set<string>();
    usageSnapshot.docs.forEach(doc => {
      const data = doc.data();
      if (data.workspaceId) {
        workspaceIds.add(data.workspaceId);
      }
    });

    // Fetch workspace names
    const workspaceMap = new Map<string, string>();
    if (workspaceIds.size > 0) {
      const workspacePromises = Array.from(workspaceIds).map(async (workspaceId) => {
        try {
          const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
          if (workspaceDoc.exists) {
            const workspaceData = workspaceDoc.data();
            workspaceMap.set(workspaceId, workspaceData?.name || 'Unknown Workspace');
          }
        } catch (error) {
          console.error(`Error fetching workspace ${workspaceId}:`, error);
        }
      });
      await Promise.all(workspacePromises);
    }

    // Map documents to response format
    const usageRecords: AICreditUsageRecord[] = usageSnapshot.docs.map(doc => {
      const data = doc.data();
      const workspaceId = data.workspaceId as string | undefined;
      const workspaceName = data.workspaceName || (workspaceId ? workspaceMap.get(workspaceId) : undefined);

      return {
        id: doc.id,
        userId: data.userId as string,
        workspaceId,
        workspaceName,
        operation: data.operation as string | undefined,
        campaignId: data.campaignId as string | undefined,
        postId: data.postId as string | undefined,
        creditsUsed: data.creditsUsed as number,
        tokenUsage: data.tokenUsage ? {
          promptTokens: data.tokenUsage.promptTokens as number,
          outputTokens: data.tokenUsage.outputTokens as number,
          totalTokens: data.tokenUsage.totalTokens as number,
        } : undefined,
        createdAt: data.createdAt?.toDate() || new Date(),
      };
    });

    return NextResponse.json({
      success: true,
      records: usageRecords,
      count: usageRecords.length,
    });
  } catch (error) {
    console.error('Error fetching AI credit usage:', error);
    return NextResponse.json(
      { error: 'Failed to fetch AI credit usage' },
      { status: 500 }
    );
  }
}
