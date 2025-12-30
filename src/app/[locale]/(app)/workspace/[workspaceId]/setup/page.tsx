"use client"

import React, { useState, useEffect, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandExtractionFlow } from '@/components/forms/brand-extraction/brand-extraction-flow'
import type { ExtractedBrandData } from '@/components/forms/brand-extraction/brand-extraction-review-v2'
import { DatabaseService } from '@/services/database-service'
import { doc, setDoc, Timestamp, onSnapshot } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import type { BrandDNA, BrandIdentity, TargetAudience, ContentGuidelines } from '@/types/database'
import { toast } from 'sonner'

/**
 * Workspace Setup Page
 * 
 * This page polls Firestore for brand extraction status after workspace creation.
 * It shows a full-screen loading animation during extraction,
 * then transitions to a review modal for the user to edit extracted data.
 */
export default function WorkspaceSetupPage() {
  const params = useParams()
  const router = useRouter()
  const { user } = useAuth()
  const { refreshData } = useWorkspace()
  
  const workspaceId = params.workspaceId as string
  
  const [isExtracting, setIsExtracting] = useState(true)
  const [extractedBrandData, setExtractedBrandData] = useState<ExtractedBrandData | null>(null)
  const [extractionJobId] = useState<string | null>('extraction')
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('Discovering Your Brand Identity...')
  const isNavigatingAway = useRef(false)
  const timeoutRef = useRef<NodeJS.Timeout | null>(null)
  const hasReceivedSnapshot = useRef(false)

  // Reset flags on mount
  useEffect(() => {
    isNavigatingAway.current = false
    hasReceivedSnapshot.current = false
  }, [])

  // Poll Firestore for extraction status
  useEffect(() => {
    console.log('[Workspace Setup] useEffect triggered, user:', !!user, 'workspaceId:', workspaceId)
    
    if (!user?.uid || !workspaceId) {
      console.log('[Workspace Setup] Skipping - conditions not met')
      return
    }
    
    console.log('[Workspace Setup] Setting up Firestore listener for workspace:', workspaceId)

    const extractionRef = doc(db, 'brand_extractions', workspaceId)
    
    // Set a timeout to redirect if no extraction document appears within 30 seconds
    // This timeout is ONLY for when the extraction API call fails completely
    // Once we start receiving updates, this timeout will be cleared
    const timeout = setTimeout(() => {
      // Only redirect if we haven't received any snapshot yet
      if (!hasReceivedSnapshot.current && !isNavigatingAway.current) {
        console.log('[Workspace Setup] No extraction document found after 30 seconds, redirecting to dashboard')
        router.replace(`/workspace/${workspaceId}/dashboard`)
      }
    }, 30000)
    timeoutRef.current = timeout
    
    // Listen to extraction status changes
    const unsubscribe = onSnapshot(extractionRef, (docSnapshot) => {
      console.log('[Workspace Setup] Snapshot received, exists:', docSnapshot.exists())
      
      // Mark that we've received a snapshot and clear timeout
      // This prevents the timeout from firing even if React StrictMode created multiple timeouts
      if (!hasReceivedSnapshot.current) {
        hasReceivedSnapshot.current = true
        if (timeoutRef.current) {
          console.log('[Workspace Setup] Received first snapshot, clearing timeout')
          clearTimeout(timeoutRef.current)
          timeoutRef.current = null
        }
      }
      
      // If document doesn't exist yet, just wait
      if (!docSnapshot.exists()) {
        console.log('[Workspace Setup] Document does not exist yet, waiting...')
        return
      }

      const extractionData = docSnapshot.data()
      console.log('[Workspace Setup] Extraction data:', extractionData)
      console.log('[Workspace Setup] Extraction status:', extractionData?.status)
      console.log('[Workspace Setup] Progress:', extractionData?.progress)
      console.log('[Workspace Setup] Message:', extractionData?.message)

      if (extractionData?.status === 'pending' || extractionData?.status === 'in_progress') {
        // Extraction in progress - show loading
        console.log('[Workspace Setup] Status is pending/in_progress, showing loading')
        setIsExtracting(true)
        
        // Update progress based on status
        if (extractionData.status === 'pending') {
          console.log('[Workspace Setup] Setting progress to 10%')
          setProgress(10)
          setMessage('Starting brand extraction...')
        } else {
          const currentProgress = extractionData.progress || 50
          console.log('[Workspace Setup] Setting progress to', currentProgress, '%')
          setProgress(currentProgress)
          setMessage(extractionData.message || 'Analyzing your brand...')
        }
      } else if (extractionData?.status === 'completed') {
        // Extraction complete - show review modal
        console.log('[Workspace Setup] Extraction completed!')
        console.log('[Workspace Setup] Extraction data.data:', extractionData.data)
        setProgress(100)
        setMessage('Complete!')
        
        const data = extractionData.data
        const extractedData = {
          branding: data?.branding || null,
          brandData: data?.brandData || null,
          targetAudience: data?.targetAudience || null,
          products: data?.products || null,
        }
        console.log('[Workspace Setup] Setting extracted brand data:', extractedData)
        setExtractedBrandData(extractedData)
        
        console.log('[Workspace Setup] Setting isExtracting to false to show review')
        setIsExtracting(false)
      } else if (extractionData?.status === 'failed') {
        // Extraction failed - show error and redirect
        console.error('[Workspace Setup] Extraction failed:', extractionData.error)
        toast.error('Failed to extract brand information', {
          description: 'You can manually fill in your brand information later.',
          duration: 8000,
        })
        router.replace(`/workspace/${workspaceId}/dashboard`)
      }
    }, (error) => {
      console.error('[Workspace Setup] Firestore listener error:', error)
      console.error('[Workspace Setup] Error code:', error.code)
      console.error('[Workspace Setup] Error message:', error.message)
      
      // If permission error, it's likely the rules are still propagating or browser cache
      // Redirect to dashboard where user can retry
      if (error.code === 'permission-denied') {
        toast.error('Permission error loading extraction status', {
          description: 'Please refresh the page or try again. If the issue persists, clear your browser cache.',
          duration: 10000,
        })
      }
      
      router.replace(`/workspace/${workspaceId}/dashboard`)
    })

    // Cleanup listener
    return () => {
      console.log('[Workspace Setup] Cleaning up listener')
      unsubscribe()
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
      // Only set navigating away flag during cleanup
      isNavigatingAway.current = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, user?.uid])


  const handleSaveReviewedBrandData = async (reviewedData: ExtractedBrandData) => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:173',message:'handleSaveReviewedBrandData called',data:{hasWorkspaceId:!!workspaceId,hasUser:!!user,hasWebsite:!!reviewedData?.brandData?.website,websiteValue:reviewedData?.brandData?.website},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
    
    if (!workspaceId || !user) {
      toast.error('Failed to save brand data. Please try again.')
      return
    }

    // Set flag immediately to prevent any extraction retriggering
    isNavigatingAway.current = true
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:183',message:'About to redirect (router.replace)',data:{redirectUrl:`/workspace/${workspaceId}/dashboard`},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion
    
    // Redirect immediately to prevent any component updates
    router.replace(`/workspace/${workspaceId}/dashboard`)

    try {
      console.log('[Workspace Setup] Saving reviewed brand data...')
      
      const brandDnaRef = doc(db, 'brand_dna', workspaceId)
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId,
        updatedAt: Timestamp.now().toDate(),
      }

      // Build Brand Identity
      const brandIdentity: Partial<BrandIdentity> = {}
      
      if (reviewedData.branding) {
        brandIdentity.branding = reviewedData.branding
      }

      if (reviewedData.brandData) {
        const { brandName, brandType, industry, tagline, mission, values, competitiveDifferentiators, tone, energy, website } = reviewedData.brandData
        if (brandName) brandIdentity.brandName = brandName
        if (brandType) brandIdentity.brandType = brandType as 'personal' | 'business'
        if (industry) brandIdentity.industry = industry
        if (tagline) brandIdentity.tagline = tagline
        if (mission) brandIdentity.mission = mission
        if (values && Array.isArray(values)) brandIdentity.values = values
        if (competitiveDifferentiators) brandIdentity.competitiveDifferentiators = competitiveDifferentiators
        if (tone) brandIdentity.tone = tone
        if (energy) brandIdentity.energy = energy
        if (website) brandIdentity.website = website
      }

      if (Object.keys(brandIdentity).length > 0) {
        brandDnaData.brandIdentity = brandIdentity
      }

      // Build Content Guidelines
      if (reviewedData.brandData?.tone) {
        const toneOfVoiceArray = typeof reviewedData.brandData.tone === 'string'
          ? reviewedData.brandData.tone.split(',').map((t: string) => t.trim()).filter((t: string) => t)
          : []

        if (toneOfVoiceArray.length > 0) {
          brandDnaData.contentGuidelines = {
            toneOfVoice: toneOfVoiceArray
          } as ContentGuidelines
        }
      }

      // Save target audience
      if (reviewedData.targetAudience) {
        brandDnaData.targetAudience = reviewedData.targetAudience as TargetAudience
      }

      // Save to Firestore
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true })
      console.log('[Workspace Setup] Brand DNA saved successfully')

      // Update workspace name and logo
      const workspaceUpdates: { name?: string; logoUrl?: string } = {}
      if (reviewedData.brandData?.brandName) {
        workspaceUpdates.name = reviewedData.brandData.brandName
      }
      if (reviewedData.branding?.logo) {
        workspaceUpdates.logoUrl = reviewedData.branding.logo
      }
      if (Object.keys(workspaceUpdates).length > 0) {
        await DatabaseService.updateWorkspace(workspaceId, workspaceUpdates)
      }

      // Refresh workspace context in background
      refreshData().catch(console.error)
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:254',message:'Before datastore trigger check',data:{hasWebsite:!!reviewedData.brandData?.website,websiteValue:reviewedData.brandData?.website,condition:reviewedData.brandData?.website ? 'WILL_TRIGGER' : 'WILL_SKIP'},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
      // #endregion
      
      // Trigger Vertex AI Search datastore creation in background if website is available
      if (reviewedData.brandData?.website) {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:257',message:'Inside datastore trigger condition',data:{workspaceId,hasUser:!!user,websiteValue:reviewedData.brandData?.website},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B,C'})}).catch(()=>{});
        // #endregion
        
        console.log('[Workspace Setup] Triggering Vertex AI Search setup...');
        const token = await user.getIdToken();
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:260',message:'About to call datastore API',data:{url:`/api/workspace/${workspaceId}/search/setup-from-onboarding`,hasToken:!!token},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
        // #endregion
        
        fetch(`/api/workspace/${workspaceId}/search/setup-from-onboarding`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }).then(async (response) => {
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:267',message:'Datastore API response received',data:{ok:response.ok,status:response.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
          // #endregion
          
          if (response.ok) {
            console.log('[Workspace Setup] ✅ Vertex AI Search setup initiated successfully');
          } else {
            const error = await response.json().catch(() => ({}));
            console.warn('[Workspace Setup] ⚠️ Vertex AI Search setup failed:', error);
          }
        }).catch((error) => {
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:274',message:'Datastore API fetch error',data:{error:error?.message || String(error)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
          // #endregion
          
          console.warn('[Workspace Setup] ⚠️ Error triggering Vertex AI Search setup:', error);
        });
      } else {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'setup/page.tsx:279',message:'Datastore trigger SKIPPED - no website',data:{reviewedDataKeys:Object.keys(reviewedData || {}),brandDataKeys:Object.keys(reviewedData?.brandData || {}),websiteValue:reviewedData?.brandData?.website},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B,D'})}).catch(()=>{});
        // #endregion
      }
      
      toast.success('Brand information saved successfully!')
    } catch (error) {
      console.error('[Workspace Setup] Error saving brand data:', error)
      toast.error('Failed to save brand data. Please try again.')
      // Reset flag on error
      isNavigatingAway.current = false
    }
  }

  return (
    <BrandExtractionFlow
      jobId={extractionJobId || undefined}
      extractedData={extractedBrandData}
      isExtracting={isExtracting}
      progress={progress}
      message={message}
      workspaceId={workspaceId}
      onSave={handleSaveReviewedBrandData}
    />
  )
}

