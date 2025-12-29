import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { checkAICredits } from '@/lib/quota-helpers';

/**
 * Generate content grounded in workspace's Vertex AI Search Data Store
 * POST /api/workspace/[workspaceId]/content/generate-grounded
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    const authHeader = request.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '');

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Verify the user's token
    const decodedToken = await adminAuth.verifyIdToken(token);
    const userId = decodedToken.uid;

    // Get the workspace to verify membership
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    
    // Check if user is a member
    const isMember = workspaceData?.ownerId === userId || workspaceData?.members?.includes(userId);

    if (!isMember) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    // Check if search is configured and active
    const searchConfig = workspaceData?.searchConfig;

    if (!searchConfig) {
      return NextResponse.json(
        { error: 'Search is not configured for this workspace. Please enable it in workspace settings.' },
        { status: 400 }
      );
    }

    if (searchConfig.status !== 'active') {
      return NextResponse.json(
        { 
          error: `Search is not active (status: ${searchConfig.status}). Please complete domain verification first.`,
          status: searchConfig.status,
        },
        { status: 400 }
      );
    }

    // Parse request body
    const body = await request.json();
    const { prompt, context, options } = body;

    if (!prompt) {
      return NextResponse.json(
        { error: 'Prompt is required' },
        { status: 400 }
      );
    }

    // Estimate credits (similar to other AI operations)
    // Grounded generation typically uses more tokens due to retrieval
    const estimatedCredits = 50; // Base cost for grounded generation

    // Check AI credits
    try {
      await checkAICredits(userId, estimatedCredits);
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Insufficient AI credits' },
        { status: 402 } // Payment Required
      );
    }

    // Build full prompt with context if provided
    let fullPrompt = prompt;
    if (context) {
      fullPrompt = `${context}\n\n${prompt}`;
    }

    console.log(`[Grounded Content] Generating for workspace ${workspaceId}, dataStore: ${searchConfig.dataStoreId}`);

    // Generate grounded content
    const result = await vertexSearchService.generateGroundedContent(
      searchConfig.dataStoreId,
      fullPrompt,
      {
        model: options?.model || 'gemini-2.5-flash',
        temperature: options?.temperature ?? 0.7,
        maxOutputTokens: options?.maxOutputTokens ?? 2048,
      }
    );

    // Record AI credit usage
    try {
      await recordAICreditUsage(userId, estimatedCredits);
    } catch (error) {
      console.error('[Grounded Content] Error recording AI credit usage:', error);
      // Don't fail the request if credit recording fails
    }

    console.log(`[Grounded Content] Successfully generated content with ${result.groundingMetadata?.groundingChunks?.length || 0} grounding chunks`);

    return NextResponse.json({
      content: result.content,
      groundingMetadata: result.groundingMetadata,
      creditsUsed: estimatedCredits,
    });

  } catch (error) {
    console.error('[Grounded Content] Error:', error);
    
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    // Check for specific error types
    if (errorMessage.includes('quota') || errorMessage.includes('Resource exhausted')) {
      return NextResponse.json(
        { error: 'API quota exceeded. Please try again later.' },
        { status: 429 }
      );
    }

    if (errorMessage.includes('not found') || errorMessage.includes('does not exist')) {
      return NextResponse.json(
        { error: 'Data store not found. Please reconfigure search in workspace settings.' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { error: `Failed to generate grounded content: ${errorMessage}` },
      { status: 500 }
    );
  }
}

