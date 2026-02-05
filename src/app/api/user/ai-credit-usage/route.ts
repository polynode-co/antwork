import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/firebase-admin';
import { getAdminDb } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

export interface AICreditUsageRecord {
  id: string;
  userId: string;
  workspaceId?: string;
  workspaceName?: string;
  workspaceLogo?: string; // Workspace brand logo URL
  operation?: string;
  model?: string; // AI model used (e.g., 'gemini-2.5-flash', 'gemini-3-flash-preview')
  campaignId?: string;
  postId?: string;
  creditsUsed: number;
  isOverage?: boolean; // Whether this usage was charged as pay-as-you-go overage
  overageCredits?: number; // How many credits were overage (could be partial)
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

    // Fetch workspace names and logos
    const workspaceMap = new Map<string, { name: string; logo?: string }>();
    if (workspaceIds.size > 0) {
      const workspacePromises = Array.from(workspaceIds).map(async (workspaceId) => {
        try {
          // Fetch workspace name and brand_dna logo in parallel
          const [workspaceDoc, brandDnaDoc] = await Promise.all([
            adminDb.collection('workspaces').doc(workspaceId).get(),
            adminDb.collection('brand_dna').doc(workspaceId).get(),
          ]);

          const workspaceData = workspaceDoc.exists ? workspaceDoc.data() : null;
          const brandDnaData = brandDnaDoc.exists ? brandDnaDoc.data() : null;

          workspaceMap.set(workspaceId, {
            name: workspaceData?.name || 'Unknown Workspace',
            logo: brandDnaData?.brandIdentity?.branding?.logo as string | undefined,
          });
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
      const workspaceInfo = workspaceId ? workspaceMap.get(workspaceId) : undefined;
      const workspaceName = data.workspaceName || workspaceInfo?.name;
      const workspaceLogo = workspaceInfo?.logo;

      return {
        id: doc.id,
        userId: data.userId as string,
        workspaceId,
        workspaceName,
        workspaceLogo,
        operation: data.operation as string | undefined,
        model: data.model as string | undefined,
        campaignId: data.campaignId as string | undefined,
        postId: data.postId as string | undefined,
        creditsUsed: data.creditsUsed as number,
        isOverage: data.isOverage as boolean | undefined,
        overageCredits: data.overageCredits as number | undefined,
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
