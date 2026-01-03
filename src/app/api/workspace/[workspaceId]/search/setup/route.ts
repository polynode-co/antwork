import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { vertexSearchService } from '@/services/vertex-search-service';
import { EmailService } from '@/services/email-service';
import type { SearchConfig } from '@/types/database';

/**
 * Setup Vertex AI Search for a workspace
 * POST /api/workspace/[workspaceId]/search/setup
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

    // Get the workspace to verify ownership/admin
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    
    // Check if user is owner or admin
    const isOwner = workspaceData?.ownerId === userId;
      const memberDetails = workspaceData?.memberDetails || [];
      const userMember = memberDetails.find((m: { userId: string; role: string }) => m.userId === userId);
      const isAdmin = userMember?.role === 'admin';

    if (!isOwner && !isAdmin) {
      return NextResponse.json(
        { error: 'Only workspace owners and admins can enable search' },
        { status: 403 }
      );
    }

    // Check if search is already configured
    if (workspaceData?.searchConfig) {
      return NextResponse.json(
        { error: 'Search is already configured for this workspace' },
        { status: 400 }
      );
    }

    // Get domain from request or BrandDNA
    const body = await request.json();
    let domain = body.domain;

    // If no domain provided, try to get from BrandDNA
    if (!domain) {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const brandDnaDoc = await brandDnaRef.get();
      
      if (brandDnaDoc.exists) {
        const brandDna = brandDnaDoc.data();
        domain = brandDna?.brandIdentity?.website;
      }
    }

    if (!domain) {
      return NextResponse.json(
        { error: 'Domain is required. Please provide a domain or configure it in Brand DNA.' },
        { status: 400 }
      );
    }

    // Normalize domain (remove protocol, trailing slash, etc.)
    domain = domain.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0];

    // Validate domain format
    const domainRegex = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,61}[a-zA-Z0-9]?(\.[a-zA-Z]{2,})+$/;
    if (!domainRegex.test(domain)) {
      return NextResponse.json(
        { error: 'Invalid domain format' },
        { status: 400 }
      );
    }

    console.log(`[Search Setup] Creating Data Store for workspace ${workspaceId}, domain: ${domain}`);

    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'search/setup/route.ts:94',message:'H1,H2,H3: API route calling createDataStore (NOT createDataStoreWithUrls)',data:{workspaceId,domain},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H3'})}).catch(()=>{});
    // #endregion

    // Create Data Store with advanced site search, target sites, and indexing
    // Note: Data Store ID will be based on the domain name (e.g., "example.com" → "example-com")
    const dataStoreId = await vertexSearchService.createDataStore(workspaceId, domain);
    
    // Note: We do NOT create a Search App (Engine) as it's not needed for grounded generation.
    // The Data Store is sufficient for RAG functionality via generateGroundedContent().
    // If you need the search() method in the future, uncomment the following:
    // const engineId = await vertexSearchService.createEngine(workspaceId, dataStoreId);

    // Update workspace with search config
    const now = Timestamp.now().toDate();
    const searchConfig: SearchConfig = {
      dataStoreId,
      // engineId is omitted - we don't create the Search App
      status: 'verification_pending',
      domain,
      createdAt: now,
      updatedAt: now,
    };

    await workspaceRef.update({
      searchConfig,
      updatedAt: now,
    });

    console.log(`[Search Setup] Successfully created search config for workspace ${workspaceId}`);

    // Send admin notification about the new datastore (non-blocking)
    try {
      // Get user profile for email notification
      const userDoc = await adminDb.collection('users').doc(userId).get();
      const userData = userDoc.data();
      
      await EmailService.sendDatastoreCreationNotification({
        workspaceId,
        workspaceName: workspaceData?.name || 'Unknown Workspace',
        domain,
        dataStoreId,
        userEmail: userData?.email || decodedToken.email || 'unknown@email.com',
        userName: userData?.displayName || decodedToken.name || 'Unknown User',
      });
      console.log('[Search Setup] Admin notification email sent');
    } catch (emailError) {
      // Log but don't fail the request
      console.error('[Search Setup] Failed to send admin notification:', emailError);
    }

    return NextResponse.json({
      success: true,
      searchConfig,
      message: 'Search setup initiated. Please check your email for domain verification instructions from Google Search Console.',
    });

  } catch (error) {
    console.error('[Search Setup] Error:', error);
    
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    // Check for quota errors
    if (errorMessage.includes('quota') || errorMessage.includes('Resource exhausted')) {
      return NextResponse.json(
        { error: 'GCP quota exceeded. Please contact support.' },
        { status: 429 }
      );
    }

    return NextResponse.json(
      { error: `Failed to setup search: ${errorMessage}` },
      { status: 500 }
    );
  }
}

