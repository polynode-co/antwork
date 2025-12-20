import { NextRequest, NextResponse } from 'next/server'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { extractKnowledgeBaseData, getExistingProducts, deduplicateProducts } from '../sync-utils'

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

    console.log(`🔍 Syncing knowledge base from website: ${website}, workspace: ${workspaceId}`)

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

    // Calculate completeness score
    const completeness = {
      products: extractedData.products.length,
      caseStudies: extractedData.caseStudies.length,
      metrics: extractedData.metrics.length,
      news: extractedData.recentNews.length,
      contentAssets: extractedData.contentAssets.length,
    }
    
    const totalItems = completeness.products + completeness.caseStudies + completeness.metrics + completeness.news + completeness.contentAssets
    const hasData = totalItems > 0
    
    // Generate recommendations
    const recommendations: string[] = []
    if (completeness.products === 0) {
      recommendations.push('Add products/services to enable product-focused content')
    }
    if (completeness.caseStudies === 0) {
      recommendations.push('Add case studies/customer stories to enable social proof content')
    }
    if (completeness.metrics === 0) {
      recommendations.push('Add business metrics to enable data-driven content')
    }
    if (completeness.news === 0) {
      recommendations.push('Add recent news/announcements to enable timely content')
    }

    // Record successful sync (only if extraction succeeded)
    try {
      const { recordKnowledgeBaseSync } = await import('@/lib/quota-helpers')
      await recordKnowledgeBaseSync(workspaceId)
      console.log(`[Knowledge Base Sync] Sync quota recorded for workspace ${workspaceId}`)
    } catch (recordError) {
      // Log error but don't fail the request - sync was successful
      console.error('[Knowledge Base Sync] Error recording sync quota:', recordError)
    }

    return NextResponse.json({
      success: true,
      data: extractedData,
      completeness: {
        score: hasData ? 'good' : 'empty',
        hasData,
        totalItems,
        breakdown: completeness,
        recommendations: recommendations.length > 0 ? recommendations : ['Knowledge Base is well-populated!']
      },
    })
  } catch (error) {
    console.error('Error syncing knowledge base:', error)
    
    // Don't record sync quota if sync failed
    // Only record quota on successful syncs
    
    return NextResponse.json(
      { 
        error: error instanceof Error ? error.message : 'Failed to sync knowledge base',
        details: error instanceof Error ? error.stack : undefined
      },
      { status: 500 }
    )
  }
}
