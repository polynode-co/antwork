"use client"

import React from 'react'
import { BrandDNA } from '@/types/database'
import { ContentGuidelinesForm, type ContentGuidelinesFormData } from './content-guidelines-form'
import { BrandIdentityStep } from './brand-identity-step'

interface BrandDnaFormContentProps {
  brandDna: BrandDNA
  currentStep: number
  onDataChange: (updatedBrandDna: BrandDNA) => void
  workspaceId: string
  onWebsiteChange?: (value: string) => void
  onExtractFromWebsite?: () => void
  websiteError?: string | null
  isExtracting?: boolean
  disableAutosave?: boolean
}

export function BrandDnaFormContent({
  brandDna,
  currentStep,
  onDataChange,
  workspaceId,
  onWebsiteChange,
  websiteError,
  disableAutosave = false
}: BrandDnaFormContentProps) {
  // Parse content guidelines data
  const parseValues = (value: string | string[] | undefined): string[] => {
    if (!value) return []
    if (Array.isArray(value)) return value
    return value.split(',').map(v => v.trim()).filter(v => v)
  }

  const contentGuidelinesFormData: ContentGuidelinesFormData = {
    mainGoals: Array.isArray(brandDna.contentGuidelines?.mainGoals) ? brandDna.contentGuidelines.mainGoals : [],
    toneOfVoice: parseValues(brandDna.contentGuidelines?.toneOfVoice),
    additionalGuidance: brandDna.contentGuidelines?.additionalGuidance || brandDna.contentGuidelines?.doNotMention || '', // Fallback to doNotMention for backward compatibility
    targetAudience: Array.isArray(brandDna.contentGuidelines?.targetAudience) ? brandDna.contentGuidelines.targetAudience : [],
  }

  const handleContentGuidelinesChange = (data: ContentGuidelinesFormData) => {
    // Only include fields that have values to avoid undefined in Firestore
    const contentGuidelines: Partial<BrandDNA['contentGuidelines']> = {}
    
    if (data.mainGoals && data.mainGoals.length > 0) {
      contentGuidelines.mainGoals = data.mainGoals
    }
    
    if (data.toneOfVoice && data.toneOfVoice.length > 0) {
      contentGuidelines.toneOfVoice = data.toneOfVoice
    }
    
    if (data.targetAudience && data.targetAudience.length > 0) {
      contentGuidelines.targetAudience = data.targetAudience
    }
    
    if (data.additionalGuidance && data.additionalGuidance.trim()) {
      contentGuidelines.additionalGuidance = data.additionalGuidance.trim()
    }
    
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      contentGuidelines
    }
    onDataChange(updatedBrandDna)
  }

  const handleBrandIdentityChange = (updatedBrandDna: BrandDNA) => {
    onDataChange(updatedBrandDna)
  }

  switch (currentStep) {
    case 1:
      return (
        <BrandIdentityStep
          brandDna={brandDna}
          onDataChange={handleBrandIdentityChange}
          workspaceId={workspaceId}
          onWebsiteChange={onWebsiteChange}
          websiteError={websiteError}
          disableAutosave={disableAutosave}
        />
      )
    case 2:
      return (
        <ContentGuidelinesForm
          data={contentGuidelinesFormData}
          onChange={handleContentGuidelinesChange}
          showFullForm={true}
          showCampaignFields={false}
        />
      )
    default:
      return null
  }
}











