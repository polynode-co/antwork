import { NextRequest, NextResponse } from 'next/server'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { getAdminDb } from '@/lib/firebase-admin'
import { Timestamp } from 'firebase-admin/firestore'

const adminDb = getAdminDb()

/**
 * Background sync endpoint - starts sync job and returns immediately
 * The actual sync runs asynchronously and updates status in Firestore
 */
export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request)
    if (authResult instanceof NextResponse) {
      return authResult // Return error response
    }

    const { userId } = authResult
    const body = await request.json()
    const { website, workspaceId } = body

    if (!website) {
      return NextResponse.json(
        { error: 'Website URL is required' },
        { status: 400 }
      )
    }

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID is required' },
        { status: 400 }
      )
    }

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Knowledge base sync service is not configured. Please contact support.' },
        { status: 500 }
      )
    }

    // Check sync quota before proceeding
    const { checkKnowledgeBaseSyncQuota } = await import('@/lib/quota-helpers')
    try {
      await checkKnowledgeBaseSyncQuota(userId, workspaceId)
    } catch (quotaError) {
      return NextResponse.json(
        { error: quotaError instanceof Error ? quotaError.message : 'Sync quota exceeded' },
        { status: 403 }
      )
    }

    // Check for existing active sync job
    const activeJobsQuery = await adminDb
      .collection('knowledge_base_sync_jobs')
      .where('workspaceId', '==', workspaceId)
      .where('status', 'in', ['pending', 'processing'])
      .limit(1)
      .get()

    if (!activeJobsQuery.empty) {
      return NextResponse.json(
        { error: 'A sync is already in progress for this workspace' },
        { status: 409 }
      )
    }

    // Create sync job document
    const jobRef = adminDb.collection('knowledge_base_sync_jobs').doc()
    const jobId = jobRef.id

    await jobRef.set({
      workspaceId,
      website,
      status: 'pending',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    })

    // Start sync asynchronously (don't await)
    processSyncJob(jobId, workspaceId, website).catch((error) => {
      console.error(`[Knowledge Base Sync] Background job ${jobId} failed:`, error)
      // Update job status to failed
      adminDb.collection('knowledge_base_sync_jobs').doc(jobId).update({
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
        updatedAt: Timestamp.now(),
        completedAt: Timestamp.now(),
      }).catch((updateError) => {
        console.error(`[Knowledge Base Sync] Failed to update job ${jobId} status:`, updateError)
      })
    })

    return NextResponse.json({
      success: true,
      jobId,
      message: 'Sync started in background',
    })
  } catch (error) {
    console.error('Error starting background sync:', error)
    return NextResponse.json(
      { 
        error: error instanceof Error ? error.message : 'Failed to start sync',
        details: error instanceof Error ? error.stack : undefined
      },
      { status: 500 }
    )
  }
}

/**
 * Process sync job asynchronously
 */
async function processSyncJob(
  jobId: string,
  workspaceId: string,
  website: string
) {
  const jobRef = adminDb.collection('knowledge_base_sync_jobs').doc(jobId)

  try {
    // Update status to processing
    await jobRef.update({
      status: 'processing',
      updatedAt: Timestamp.now(),
    })

    console.log(`[Knowledge Base Sync] Starting background job ${jobId} for workspace ${workspaceId}`)

    // Import sync logic from the utils file
    const { extractKnowledgeBaseData, getExistingProducts, deduplicateProducts } = await import('../sync-utils')
    const { recordKnowledgeBaseSync } = await import('@/lib/quota-helpers')

    // Run extraction and database fetch in parallel
    const [extractedData, existingProducts] = await Promise.all([
      extractKnowledgeBaseData(website),
      getExistingProducts(workspaceId)
    ])

    // Deduplicate products using batched LLM calls
    if (extractedData.products.length > 0 && existingProducts.length > 0) {
      console.log(`[Knowledge Base Sync] Running batched LLM deduplication for ${extractedData.products.length} products against ${existingProducts.length} existing...`)
      extractedData.products = await deduplicateProducts(extractedData.products, existingProducts)
    }

    // Calculate result summary
    const result = {
      products: extractedData.products.length,
      caseStudies: extractedData.caseStudies.length,
      metrics: extractedData.metrics.length,
      news: extractedData.recentNews.length,
      assets: extractedData.contentAssets.length,
      totalNew: extractedData.products.length + 
                extractedData.caseStudies.length + 
                extractedData.metrics.length + 
                extractedData.recentNews.length + 
                extractedData.contentAssets.length
    }

    // Store extracted data in knowledge_base document for the frontend to pick up
    // The frontend will check for provisional items and show them
    const kbRef = adminDb.collection('knowledge_base').doc(workspaceId)
    const kbDoc = await kbRef.get()
    
    const existingKb = kbDoc.exists ? kbDoc.data() : {}
    const existingProvisionalProducts = existingKb?.provisionalProducts || []
    const existingProvisionalCaseStudies = existingKb?.provisionalCaseStudies || []
    const existingProvisionalMetrics = existingKb?.provisionalMetrics || []
    const existingProvisionalNews = existingKb?.provisionalNews || []
    const existingProvisionalAssets = existingKb?.provisionalAssets || []

    // Create provisional items with unique IDs
    const provisionalProducts = extractedData.products.map((p, idx) => ({
      ...p,
      _provisional: true,
      _provisionalId: `provisional-product-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 9)}`
    }))

    const provisionalCaseStudies = extractedData.caseStudies.map((cs, idx) => ({
      ...cs,
      _provisional: true,
      _provisionalId: `provisional-casestudy-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 9)}`
    }))

    const provisionalMetrics = extractedData.metrics.map((m, idx) => ({
      ...m,
      _provisional: true,
      _provisionalId: `provisional-metric-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 9)}`
    }))

    const provisionalNews = extractedData.recentNews.map((n, idx) => ({
      ...n,
      _provisional: true,
      _provisionalId: `provisional-news-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 9)}`
    }))

    const provisionalAssets = extractedData.contentAssets.map((a, idx) => ({
      ...a,
      _provisional: true,
      _provisionalId: `provisional-asset-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 9)}`
    }))

    // Merge with existing provisional items
    const dataToWrite = {
      ...existingKb,
      workspaceId, // Ensure workspaceId is always set for security rules
      provisionalProducts: [...provisionalProducts, ...existingProvisionalProducts],
      provisionalCaseStudies: [...provisionalCaseStudies, ...existingProvisionalCaseStudies],
      provisionalMetrics: [...provisionalMetrics, ...existingProvisionalMetrics],
      provisionalNews: [...provisionalNews, ...existingProvisionalNews],
      provisionalAssets: [...provisionalAssets, ...existingProvisionalAssets],
    }
    
    console.log(`[Knowledge Base Sync] Writing provisional data to Firestore:`, {
      provisionalProductsCount: dataToWrite.provisionalProducts.length,
      provisionalCaseStudiesCount: dataToWrite.provisionalCaseStudies.length,
      provisionalMetricsCount: dataToWrite.provisionalMetrics.length,
      provisionalNewsCount: dataToWrite.provisionalNews.length,
      provisionalAssetsCount: dataToWrite.provisionalAssets.length,
      workspaceId
    })
    
    await kbRef.set(dataToWrite, { merge: true })
    
    console.log(`[Knowledge Base Sync] Successfully wrote provisional data to knowledge_base/${workspaceId}`)

    // Record successful sync quota
    try {
      await recordKnowledgeBaseSync(workspaceId)
      console.log(`[Knowledge Base Sync] Sync quota recorded for workspace ${workspaceId}`)
    } catch (recordError) {
      console.error('[Knowledge Base Sync] Error recording sync quota:', recordError)
    }

    // Update job status to completed
    console.log(`[Knowledge Base Sync] Updating job ${jobId} status to completed with result:`, result)
    
    await jobRef.update({
      status: 'completed',
      result,
      updatedAt: Timestamp.now(),
      completedAt: Timestamp.now(),
    })

    console.log(`[Knowledge Base Sync] Background job ${jobId} completed successfully - status updated to 'completed'`)
  } catch (error) {
    console.error(`[Knowledge Base Sync] Background job ${jobId} failed:`, error)
    
    // Update job status to failed
    await jobRef.update({
      status: 'failed',
      error: error instanceof Error ? error.message : 'Unknown error',
      updatedAt: Timestamp.now(),
      completedAt: Timestamp.now(),
    })
    
    throw error
  }
}



