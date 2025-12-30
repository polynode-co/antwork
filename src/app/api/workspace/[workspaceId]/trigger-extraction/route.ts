import { NextRequest, NextResponse } from 'next/server'
import { adminAuth, adminDb } from '@/lib/firebase-admin'
import { Timestamp } from 'firebase-admin/firestore'

/**
 * Trigger brand extraction for a workspace
 * POST /api/workspace/[workspaceId]/trigger-extraction
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params
    const authHeader = request.headers.get('authorization')
    const token = authHeader?.replace('Bearer ', '')

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Verify the user's token
    const decodedToken = await adminAuth.verifyIdToken(token)
    const userId = decodedToken.uid

    // Get the workspace to verify ownership
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId)
    const workspaceDoc = await workspaceRef.get()

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 })
    }

    const workspaceData = workspaceDoc.data()
    if (workspaceData?.ownerId !== userId && !workspaceData?.members?.includes(userId)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
    }

    // Get website URL from request
    const { website } = await request.json()
    if (!website) {
      return NextResponse.json({ error: 'Website URL is required' }, { status: 400 })
    }

    // Check if extraction is already in progress or completed
    const extractionRef = adminDb.collection('brand_extractions').doc(workspaceId)
    const extractionDoc = await extractionRef.get()

    if (extractionDoc.exists) {
      const extractionData = extractionDoc.data()
      
      // If extraction is in progress, return existing status
      if (extractionData?.status === 'in_progress') {
        return NextResponse.json({
          success: true,
          status: 'in_progress',
          message: 'Extraction already in progress'
        })
      }

      // If extraction completed recently (within 1 hour), don't re-extract
      if (extractionData?.status === 'completed' && extractionData?.completedAt) {
        const completedAt = extractionData.completedAt.toDate()
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)
        
        if (completedAt > oneHourAgo) {
          return NextResponse.json({
            success: true,
            status: 'completed',
            message: 'Extraction already completed',
            data: extractionData.data
          })
        }
      }
    }

    // Create/update extraction status document
    console.log('[Trigger Extraction] Creating extraction document for workspace:', workspaceId)
    await extractionRef.set({
      workspaceId,
      website,
      status: 'pending',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      userId
    })
    console.log('[Trigger Extraction] Extraction document created with status: pending')

    // Trigger extraction asynchronously (don't wait for it)
    // The extraction will run in the background
    console.log('[Trigger Extraction] Starting async extraction in background')
    triggerExtractionAsync(workspaceId, website, token).catch(error => {
      console.error('[Trigger Extraction] Error in async extraction:', error)
    })

    console.log('[Trigger Extraction] API response sent, extraction running in background')
    return NextResponse.json({
      success: true,
      status: 'pending',
      message: 'Extraction initiated'
    })
  } catch (error) {
    console.error('[Trigger Extraction] Error:', error)
    return NextResponse.json(
      { error: 'Failed to trigger extraction' },
      { status: 500 }
    )
  }
}

/**
 * Trigger extraction asynchronously
 * This runs in the background and updates the extraction status
 */
async function triggerExtractionAsync(workspaceId: string, website: string, token: string) {
  console.log('[Trigger Extraction Async] Starting async extraction for workspace:', workspaceId)
  const extractionRef = adminDb.collection('brand_extractions').doc(workspaceId)

  try {
    // Small delay to ensure document is created
    await new Promise(resolve => setTimeout(resolve, 100))
    
    // Update status to in_progress with initial progress
    console.log('[Trigger Extraction Async] Updating status to in_progress')
    await extractionRef.set({
      workspaceId,
      website,
      status: 'in_progress',
      progress: 10,
      message: 'Starting brand extraction...',
      startedAt: Timestamp.now(),
      updatedAt: Timestamp.now()
    }, { merge: true })
    console.log('[Trigger Extraction Async] Status updated to in_progress with 10% progress')

    // Get the base URL for API calls
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
    console.log('[Trigger Extraction Async] Using base URL:', baseUrl)

    // Track completion for progress updates
    let completedCount = 0
    const totalCount = 3
    const updateProgress = async () => {
      completedCount++
      const progressPercent = Math.round((completedCount / totalCount) * 100)
      const messages = [
        'Extracting logo and colors...',
        'Analyzing brand personality...',
        'Identifying target audience...'
      ]
      
      console.log(`[Trigger Extraction Async] Progress: ${completedCount}/${totalCount} (${progressPercent}%)`)
      
      await extractionRef.set({
        progress: progressPercent,
        message: messages[Math.min(completedCount, messages.length - 1)],
        updatedAt: Timestamp.now()
      }, { merge: true })
    }

    // Call all four brand extraction endpoints in parallel with progress tracking
    const extractionPromises = [
      fetch(`${baseUrl}/api/ai/brand/extract/branding`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website,
          workspaceId,
        }),
      }).then(async (response) => {
        await updateProgress()
        return response
      }),
      fetch(`${baseUrl}/api/ai/brand/extract/brand-data`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website,
          workspaceId,
        }),
      }).then(async (response) => {
        await updateProgress()
        return response
      }),
      fetch(`${baseUrl}/api/ai/brand/extract/target-audience`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website,
          workspaceId,
        }),
      }).then(async (response) => {
        await updateProgress()
        return response
      }),
      fetch(`${baseUrl}/api/ai/brand/extract/products`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website,
          workspaceId,
        }),
      }).then(async (response) => {
        await updateProgress()
        return response
      }),
    ]
    
    const [brandingResponse, brandDataResponse, targetAudienceResponse, productsResponse] = await Promise.allSettled(extractionPromises)

    // Process responses and check for insufficient credits errors
    let brandingData = null
    let hasInsufficientCredits = false
    
    if (brandingResponse.status === 'fulfilled' && brandingResponse.value.ok) {
      const brandingResult = await brandingResponse.value.json()
      brandingData = brandingResult.data
      console.log('[Trigger Extraction] Branding data extracted:', brandingData)
    } else if (brandingResponse.status === 'fulfilled' && !brandingResponse.value.ok) {
      const errorResult = await brandingResponse.value.json().catch(() => ({}))
      if (errorResult.error?.toLowerCase().includes('credits') || brandingResponse.value.status === 402) {
        hasInsufficientCredits = true
        console.warn('[Trigger Extraction] Branding extraction failed due to insufficient credits')
      }
    }

    let brandData = null
    if (brandDataResponse.status === 'fulfilled' && brandDataResponse.value.ok) {
      const brandDataResult = await brandDataResponse.value.json()
      brandData = brandDataResult.data
      console.log('[Trigger Extraction] Brand data extracted:', brandData)
    } else if (brandDataResponse.status === 'fulfilled' && !brandDataResponse.value.ok) {
      const errorResult = await brandDataResponse.value.json().catch(() => ({}))
      if (errorResult.error?.toLowerCase().includes('credits') || brandDataResponse.value.status === 402) {
        hasInsufficientCredits = true
        console.warn('[Trigger Extraction] Brand data extraction failed due to insufficient credits')
      }
    }

    let targetAudienceData = null
    if (targetAudienceResponse.status === 'fulfilled' && targetAudienceResponse.value.ok) {
      const targetAudienceResult = await targetAudienceResponse.value.json()
      targetAudienceData = targetAudienceResult.data
      console.log('[Trigger Extraction] Target audience data extracted:', targetAudienceData)
    } else if (targetAudienceResponse.status === 'fulfilled' && !targetAudienceResponse.value.ok) {
      const errorResult = await targetAudienceResponse.value.json().catch(() => ({}))
      if (errorResult.error?.toLowerCase().includes('credits') || targetAudienceResponse.value.status === 402) {
        hasInsufficientCredits = true
        console.warn('[Trigger Extraction] Target audience extraction failed due to insufficient credits')
      }
    }
    
    let productsData = null
    if (productsResponse.status === 'fulfilled' && productsResponse.value.ok) {
      const productsResult = await productsResponse.value.json()
      productsData = productsResult.data
      console.log('[Trigger Extraction] Products data extracted:', productsData)
    } else if (productsResponse.status === 'fulfilled' && !productsResponse.value.ok) {
      const errorResult = await productsResponse.value.json().catch(() => ({}))
      if (errorResult.error?.toLowerCase().includes('credits') || productsResponse.value.status === 402) {
        hasInsufficientCredits = true
        console.warn('[Trigger Extraction] Products extraction failed due to insufficient credits')
      }
    }

    // Count successes
    const successCount = [brandingData, brandData, targetAudienceData, productsData].filter(Boolean).length
    console.log('[Trigger Extraction] Successfully extracted', successCount, 'out of 4 datasets')

    // If all failed due to insufficient credits, mark as completed with warning instead of failed
    if (successCount === 0 && hasInsufficientCredits) {
      console.warn('[Trigger Extraction] All extractions failed due to insufficient credits - marking as completed with warning')
      const warningMessage = 'Brand extraction service credits have been exhausted. Please enter your brand information manually.'
      await extractionRef.set({
        workspaceId,
        website,
        status: 'completed',
        progress: 100,
        message: 'Extraction service temporarily unavailable',
        warning: warningMessage,
        completedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
        data: {
          branding: null,
          brandData: null,
          targetAudience: null,
          products: null,
          _warning: warningMessage, // Include in data so it's accessible when resolving
        }
      }, { merge: true })
      console.log('[Trigger Extraction] Status updated to completed with warning')
      return
    }

    // If all failed for other reasons, throw error
    if (successCount === 0) {
      throw new Error('Failed to extract any brand information')
    }

    // Update extraction status with results
    console.log('[Trigger Extraction] Updating Firestore with completed status...')
    console.log('[Trigger Extraction] Data to save:', {
      branding: brandingData?.branding,
      brandData: brandData?.brandData,
      targetAudience: targetAudienceData?.targetAudienceData,
      products: productsData?.products,
    })
    
    await extractionRef.set({
      workspaceId,
      website,
      status: 'completed',
      progress: 100,
      message: 'Complete!',
      completedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      data: {
        branding: brandingData?.branding || null,
        brandData: brandData?.brandData || null,
        targetAudience: targetAudienceData?.targetAudienceData || null,
        products: productsData?.products || null,
      }
    }, { merge: true })

    console.log('[Trigger Extraction] Firestore updated successfully with status: completed')

    console.log('[Trigger Extraction Async] Extraction completed successfully')
  } catch (error) {
    console.error('[Trigger Extraction Async] Error during extraction:', error)
    
    // Update status to failed
    console.log('[Trigger Extraction Async] Updating status to failed')
    await extractionRef.set({
      workspaceId,
      website,
      status: 'failed',
      error: error instanceof Error ? error.message : 'Unknown error',
      updatedAt: Timestamp.now()
    }, { merge: true })
    console.log('[Trigger Extraction Async] Status updated to failed')
  }
}

