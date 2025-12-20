/**
 * Brand Extraction Background Job API
 * 
 * Starts brand extraction jobs asynchronously with Firestore job tracking.
 * Returns immediately with a job ID while extraction runs in the background.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';

const adminDb = getAdminDb();

/**
 * Background extraction endpoint - starts extraction job and returns immediately
 * The actual extraction runs asynchronously and updates status in Firestore
 */
export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }

    const { userId } = authResult;
    const body = await request.json();
    const { website, workspaceId } = body;

    if (!website) {
      return NextResponse.json(
        { error: 'Website URL is required' },
        { status: 400 }
      );
    }

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID is required' },
        { status: 400 }
      );
    }

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Brand extraction service is not configured. Please contact support.' },
        { status: 500 }
      );
    }

    // Check for existing active extraction job
    const activeJobsQuery = await adminDb
      .collection('brand_extraction_jobs')
      .where('workspaceId', '==', workspaceId)
      .where('status', 'in', ['pending', 'processing'])
      .limit(1)
      .get();

    if (!activeJobsQuery.empty) {
      return NextResponse.json(
        { error: 'A brand extraction is already in progress for this workspace' },
        { status: 409 }
      );
    }

    // Create extraction job document
    const jobRef = adminDb.collection('brand_extraction_jobs').doc();
    const jobId = jobRef.id;

    await jobRef.set({
      workspaceId,
      website,
      status: 'pending',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Start extraction asynchronously (don't await)
    processExtractionJob(jobId, workspaceId, website, userId).catch((error) => {
      console.error(`[Brand Extraction] Background job ${jobId} failed:`, error);
      // Update job status to failed
      adminDb.collection('brand_extraction_jobs').doc(jobId).update({
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
        updatedAt: Timestamp.now(),
        completedAt: Timestamp.now(),
      }).catch((updateError) => {
        console.error(`[Brand Extraction] Failed to update job ${jobId} status:`, updateError);
      });
    });

    return NextResponse.json({
      success: true,
      jobId,
      message: 'Brand extraction started in background',
    });
  } catch (error) {
    console.error('Error starting background extraction:', error);
    return NextResponse.json(
      { 
        error: error instanceof Error ? error.message : 'Failed to start extraction',
        details: error instanceof Error ? error.stack : undefined
      },
      { status: 500 }
    );
  }
}

/**
 * Process extraction job asynchronously
 */
async function processExtractionJob(
  jobId: string,
  workspaceId: string,
  website: string,
  userId: string
) {
  const jobRef = adminDb.collection('brand_extraction_jobs').doc(jobId);

  try {
    // Update status to processing
    await jobRef.update({
      status: 'processing',
      updatedAt: Timestamp.now(),
    });

    console.log(`[Brand Extraction] Starting background job ${jobId} for workspace ${workspaceId}`);

    // Import extraction logic from the individual endpoints
    // We'll call them via HTTP to reuse existing logic
    const token = await getServiceAccountToken();
    
    const [brandingResponse, brandDataResponse, targetAudienceResponse] = await Promise.allSettled([
      fetch(`${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/api/ai/brand/extract/branding`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ website, workspaceId }),
      }),
      fetch(`${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/api/ai/brand/extract/brand-data`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ website, workspaceId }),
      }),
      fetch(`${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/api/ai/brand/extract/target-audience`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ website, workspaceId }),
      }),
    ]);

    // Process responses
    const extractedData: Record<string, unknown> = {};
    const errors: Record<string, string> = {};

    if (brandingResponse.status === 'fulfilled' && brandingResponse.value.ok) {
      const result = await brandingResponse.value.json();
      extractedData.branding = result.data;
    } else {
      errors.branding = brandingResponse.status === 'rejected' 
        ? String(brandingResponse.reason) 
        : 'Branding extraction failed';
    }

    if (brandDataResponse.status === 'fulfilled' && brandDataResponse.value.ok) {
      const result = await brandDataResponse.value.json();
      extractedData.brandData = result.data;
    } else {
      errors.brandData = brandDataResponse.status === 'rejected' 
        ? String(brandDataResponse.reason) 
        : 'Brand data extraction failed';
    }

    if (targetAudienceResponse.status === 'fulfilled' && targetAudienceResponse.value.ok) {
      const result = await targetAudienceResponse.value.json();
      extractedData.targetAudience = result.data;
    } else {
      errors.targetAudience = targetAudienceResponse.status === 'rejected' 
        ? String(targetAudienceResponse.reason) 
        : 'Target audience extraction failed';
    }

    // Determine final status
    const successCount = Object.keys(extractedData).length;
    const totalCount = 3;
    const finalStatus = successCount > 0 ? 'completed' : 'failed';

    // Update job status
    await jobRef.update({
      status: finalStatus,
      extractedData: successCount > 0 ? extractedData : undefined,
      errors: Object.keys(errors).length > 0 ? errors : undefined,
      updatedAt: Timestamp.now(),
      completedAt: Timestamp.now(),
    });

    console.log(`[Brand Extraction] Background job ${jobId} completed: ${successCount}/${totalCount} extractions succeeded`);
  } catch (error) {
    console.error(`[Brand Extraction] Background job ${jobId} failed:`, error);
    
    // Update job status to failed
    await jobRef.update({
      status: 'failed',
      error: error instanceof Error ? error.message : 'Unknown error',
      updatedAt: Timestamp.now(),
      completedAt: Timestamp.now(),
    });
    
    throw error;
  }
}

/**
 * Get service account token for internal API calls
 * This is a simplified version - in production, use proper service account auth
 */
async function getServiceAccountToken(): Promise<string> {
  // For now, we'll use the admin token approach
  // In production, this should use service account credentials
  const adminToken = process.env.ADMIN_API_TOKEN;
  if (!adminToken) {
    throw new Error('ADMIN_API_TOKEN not configured');
  }
  return adminToken;
}


