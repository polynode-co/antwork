"use client"

import React, { useState, useEffect, useRef } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandExtractionFlow } from '@/components/forms/brand-extraction/brand-extraction-flow'
import type { ExtractedBrandData } from '@/components/forms/brand-extraction/brand-extraction-review-v2'
import { DatabaseService } from '@/services/database-service'
import { doc, setDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import type { BrandDNA, BrandIdentity, TargetAudience, ContentGuidelines } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Workspace Setup Page
 * 
 * This page handles brand extraction after workspace creation.
 * It shows a full-screen loading animation during extraction,
 * then transitions to a review modal for the user to edit extracted data.
 */
export default function WorkspaceSetupPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user } = useAuth()
  const { refreshData } = useWorkspace()
  
  const workspaceId = params.workspaceId as string
  const website = searchParams.get('website')
  
  const [isExtracting, setIsExtracting] = useState(true) // Start as true to prevent flicker
  const [extractedBrandData, setExtractedBrandData] = useState<ExtractedBrandData | null>(null)
  const [extractionJobId, setExtractionJobId] = useState<string | null>('extraction')
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('Discovering Your Brand Identity...')
  const hasStartedExtraction = useRef(false)
  const isNavigatingAway = useRef(false)

  // Start extraction on mount (only once when creating workspace)
  useEffect(() => {
    // Only run extraction once
    if (hasStartedExtraction.current) return
    // Don't start if we're navigating away
    if (isNavigatingAway.current) return
    if (!user?.uid || !workspaceId || !website) return

    console.log('[Workspace Setup] Starting brand extraction')
    hasStartedExtraction.current = true
    startExtraction(website)
    
    // Cleanup: prevent any extraction on unmount
    return () => {
      isNavigatingAway.current = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const startExtraction = async (websiteUrl: string) => {
    if (!user?.uid) return
    // Don't start if we're navigating away
    if (isNavigatingAway.current) {
      console.log('[Workspace Setup] Skipping extraction - navigating away')
      return
    }

    setIsExtracting(true)
    setExtractionJobId('extraction')
    setProgress(0)
    setMessage('Discovering Your Brand Identity...')

    try {
      const token = await user.getIdToken()
      
      // Track progress for each step
      setProgress(10)
      setMessage('Extracting logo and colors...')
      
      // Call all three brand extraction endpoints in parallel
      const [brandingResponse, brandDataResponse, targetAudienceResponse] = await Promise.allSettled([
        fetch('/api/ai/brand/extract/branding', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteUrl,
            workspaceId,
          }),
        }).then(res => {
          setProgress(33)
          return res
        }),
        fetch('/api/ai/brand/extract/brand-data', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteUrl,
            workspaceId,
          }),
        }).then(res => {
          setProgress(66)
          setMessage('Analyzing brand personality...')
          return res
        }),
        fetch('/api/ai/brand/extract/target-audience', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteUrl,
            workspaceId,
          }),
        }).then(res => {
          setProgress(90)
          setMessage('Identifying target audience...')
          return res
        }),
      ])

      // Process responses
      let brandingData = null
      if (brandingResponse.status === 'fulfilled' && brandingResponse.value.ok) {
        const brandingResult = await brandingResponse.value.json()
        brandingData = brandingResult.data
      }

      let brandData = null
      if (brandDataResponse.status === 'fulfilled' && brandDataResponse.value.ok) {
        const brandDataResult = await brandDataResponse.value.json()
        brandData = brandDataResult.data
      }

      let targetAudienceData = null
      if (targetAudienceResponse.status === 'fulfilled' && targetAudienceResponse.value.ok) {
        const targetAudienceResult = await targetAudienceResponse.value.json()
        targetAudienceData = targetAudienceResult.data
      }

      // Count successes
      const successCount = [brandingData, brandData, targetAudienceData].filter(Boolean).length

      // Ensure we have at least some data
      if (successCount === 0) {
        throw new Error('Failed to extract any brand information')
      }

      // Generate AI insights
      let insights = null
      setProgress(95)
      setMessage('Generating insights...')
      
      try {
        const insightsResponse = await fetch('/api/ai/brand/generate-insights', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            branding: brandingData?.branding,
            brandData: brandData?.brandData,
            targetAudience: targetAudienceData?.targetAudienceData,
          }),
        })

        if (insightsResponse.ok) {
          const insightsResult = await insightsResponse.json()
          insights = insightsResult.insights
        }
      } catch (error) {
        console.warn('[Workspace Setup] Error generating insights:', error)
      }
      
      console.log('[Workspace Setup] Extraction completed, setting data for review')

      // Set extracted data for review
      setExtractedBrandData({
        branding: brandingData?.branding || null,
        brandData: brandData?.brandData || null,
        targetAudience: targetAudienceData?.targetAudienceData || null,
        insights: insights || null
      })

      // Mark extraction as complete (triggers review modal)
      setProgress(100)
      setMessage('Complete!')
      setIsExtracting(false)
    } catch (error) {
      console.error('[Workspace Setup] Error during extraction:', error)
      const errorMessage = error instanceof Error ? error.message : 'Failed to extract brand information'
      
      toast.error('Failed to extract brand information', {
        description: 'You can manually fill in your brand information later.',
        duration: 8000,
      })
      
      // Redirect to dashboard on error
      router.replace(`/workspace/${workspaceId}/dashboard`)
    }
  }

  const handleSaveReviewedBrandData = async (reviewedData: ExtractedBrandData) => {
    if (!workspaceId || !user) {
      toast.error('Failed to save brand data. Please try again.')
      return
    }

    // Set flag immediately to prevent any extraction retriggering
    isNavigatingAway.current = true
    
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
      if (reviewedData.brandData?.toneOfVoice) {
        const toneOfVoiceArray = typeof reviewedData.brandData.toneOfVoice === 'string'
          ? reviewedData.brandData.toneOfVoice.split(',').map((t: string) => t.trim()).filter((t: string) => t)
          : Array.isArray(reviewedData.brandData.toneOfVoice)
          ? reviewedData.brandData.toneOfVoice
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
      websiteUrl={website || undefined}
      onSave={handleSaveReviewedBrandData}
    />
  )
}

