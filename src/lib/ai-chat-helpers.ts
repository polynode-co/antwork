import { NextRequest } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { checkAICredits } from '@/lib/quota-helpers';

import type { Workspace } from '@/types/database';

export interface AuthResult {
  userId: string;
  workspaceId: string;
  workspaceData: Workspace;
}

const adminDb = getAdminDb();

/**
 * Verify authentication and fetch workspace data
 */
interface RequestBody {
  workspaceId?: string;
  [key: string]: unknown;
}

export async function verifyAuthAndWorkspace(
  request: NextRequest,
  body: RequestBody
): Promise<{ success: false; response: Response } | { success: true; data: AuthResult }> {
  // Verify authentication
  const authResult = await verifyAuthOrRespond(request);
  if (authResult instanceof Response) {
    return { success: false, response: authResult };
  }
  const userId = authResult.userId;

  const { workspaceId } = body;

  // Validate workspace ID
  if (!workspaceId) {
    return {
      success: false,
      response: new Response(
        JSON.stringify({ error: 'workspaceId is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      ),
    };
  }

  // Fetch workspace
  const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
  const workspaceDoc = await workspaceRef.get();

  if (!workspaceDoc.exists) {
    return {
      success: false,
      response: new Response(
        JSON.stringify({ error: 'Workspace not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      ),
    };
  }

  const workspaceData = workspaceDoc.data() as Workspace;

  return {
    success: true,
    data: {
      userId,
      workspaceId,
      workspaceData,
    },
  };
}

/**
 * Check if user has sufficient AI credits
 */
export async function verifyAICredits(
  userId: string,
  estimatedCredits: number
): Promise<Response | null> {
  try {
    await checkAICredits(userId, estimatedCredits);
    return null;
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Insufficient AI credits',
      }),
      { status: 402, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
